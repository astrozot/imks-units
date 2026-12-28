// Extracts named passes, settlements and lakes from an OpenStreetMap extract,
// one tab-separated line each, for tools/terrain-osm-names.py (see build.sh):
//   group code type(n|w|r) id lat lon ele radius(m) name other-names(|)
//
// Passes: natural=saddle or mountain_pass=yes nodes. Settlements: place=city,
// town, village or hamlet nodes (their own point, never a territory). Lakes:
// natural=water, water=* or landuse=reservoir areas (a point on the area),
// without rivers, canals and technical basins. Localities (for the search
// only): place=locality, farm, isolated_dwelling, suburb, quarter and
// neighbourhood, as nodes or areas, and buildings, farmyards, huts and inns
// named as an alpine pasture (malga, alm, alpage…).
import com.onthegomap.planetiler.FeatureCollector;
import com.onthegomap.planetiler.Planetiler;
import com.onthegomap.planetiler.Profile;
import com.onthegomap.planetiler.config.Arguments;
import com.onthegomap.planetiler.geo.GeometryException;
import com.onthegomap.planetiler.reader.SourceFeature;
import com.onthegomap.planetiler.reader.osm.OsmElement;
import com.onthegomap.planetiler.reader.osm.OsmSourceFeature;
import java.io.PrintWriter;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

public class NamesProfile implements Profile {
  static final Set<String> PLACES = Set.of("city", "town", "village", "hamlet");
  // Search only: localities, farms and lone houses, quarters.
  static final Map<String, String> LOCALITIES = Map.of("locality", "LOC", "isolated_dwelling", "FARM", "farm", "FARM", "suburb", "QTR", "quarter", "QTR", "neighbourhood", "QTR");
  // Alpine pastures are often mapped only as a named building, farmyard or inn.
  static final Pattern PASTURE = Pattern.compile("(?iu)\\b(malga|malghe|casera|alpeggio|baita|stavolo|alpage|chalet d'alpage|alm|almhütte|alphütte|sennerei|sennhütte|alp|alpe|seter|sæter|støl)\\b|\\p{L}{3}(alm|almhütte|alpe|alp)\\b");
  static final Set<String> NOT_LAKES = Set.of("river", "canal", "stream", "ditch", "drain", "lock", "moat", "wastewater", "basin",
    "fountain", "pool", "swimming_pool", "reflecting_pool", "harbour", "fish_pass", "rapids", "stream_pool", "tailings_pond", "bay", "cove");
  static final List<String> OTHER_NAMES = List.of("name:en", "name:it", "name:de", "name:fr", "name:sl", "name:rm", "name:lld", "alt_name", "official_name", "short_name");
  final PrintWriter out;
  long count = 0;
  NamesProfile(PrintWriter out) { this.out = out; }

  static String clean(Object value) { return value == null ? "" : value.toString().replaceAll("\\s+", " ").trim(); }

  static String locality(SourceFeature sf, String name) {
    String code = LOCALITIES.get(clean(sf.getTag("place")));
    if (code != null) return code;
    boolean building = sf.hasTag("building") || sf.hasTag("landuse", "farmyard") || sf.hasTag("amenity", "restaurant", "cafe", "bar") || sf.hasTag("tourism", "alpine_hut", "wilderness_hut", "chalet");
    return building && PASTURE.matcher(name).find() ? "FARM" : null;
  }

  @Override
  public void processFeature(SourceFeature sf, FeatureCollector features) {
    String name = clean(sf.getTag("name"));
    if (name.isEmpty() || name.length() > 200) return;
    String group = null, code = null;
    if (sf.isPoint()) {
      if (sf.hasTag("natural", "saddle") || sf.hasTag("mountain_pass", "yes")) { group = "passes"; code = "PASS"; }
      else if (PLACES.contains(clean(sf.getTag("place")))) { group = "settlements"; code = "PPL"; }
      else code = locality(sf, name);
    } else if (sf.canBePolygon() && (sf.hasTag("natural", "water") || sf.hasTag("landuse", "reservoir")) && !NOT_LAKES.contains(clean(sf.getTag("water")))) { group = "water"; code = "LK"; }
    else if (sf.canBePolygon()) code = locality(sf, name);
    if (group == null && code != null) group = "localities";
    if (group == null || !(sf instanceof OsmSourceFeature osm)) return;
    double x, y, radius = 0;
    try {
      var point = sf.isPoint() ? sf.worldGeometry().getCoordinate() : sf.pointOnSurface().getCoordinate();
      if (point == null) return;
      x = point.x; y = point.y;
      if (!sf.isPoint()) { var box = sf.worldGeometry().getEnvelopeInternal(); radius = Math.hypot(box.getWidth(), box.getHeight()) / 2; }
    } catch (GeometryException e) { return; }
    double lat = Math.toDegrees(Math.atan(Math.sinh(Math.PI * (1 - 2 * y)))), lon = x * 360 - 180;
    var others = new LinkedHashSet<String>();
    for (String key : OTHER_NAMES) for (String part : clean(sf.getTag(key)).split(";")) if (!part.isBlank() && !part.trim().equals(name)) others.add(part.trim().replace("|", " "));
    var element = osm.originalElement();
    String type = element instanceof OsmElement.Relation ? "r" : element instanceof OsmElement.Way ? "w" : "n";
    String line = String.join("\t", group, code, type, Long.toString(sf.id()), String.format(Locale.ROOT, "%.6f", lat), String.format(Locale.ROOT, "%.6f", lon),
      clean(sf.getTag("ele")), Long.toString(Math.round(radius * 40075016.686 * Math.cos(Math.toRadians(lat)))), name, String.join("|", others));
    synchronized (out) { out.println(line); count++; }
  }
  @Override public String name() { return "Terrain names"; }

  public static void main(String[] args) throws Exception {
    var arguments = Arguments.fromArgsOrConfigFile(args);
    try (var out = new PrintWriter(Files.newBufferedWriter(Path.of(arguments.getString("names", "names output", "names.tsv"))))) {
      var profile = new NamesProfile(out);
      Planetiler.create(arguments).setProfile(profile)
        .addOsmSource("osm", Path.of(arguments.getString("osm_path", "OSM input", "input.osm.pbf")))
        .overwriteOutput(Path.of(arguments.getString("output", "unused tile output", "unused.mbtiles"))).run();
      System.out.println("Names written: " + profile.count);
    }
  }
}
