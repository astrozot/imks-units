// Terra trail data: hiking-route membership and difficulty of OSM ways, from an
// OpenStreetMap extract, written as way records (no tiles). Terra matches the
// ways to the OpenFreeMap base map's own lines, which carry the same node
// positions, and tags those lines (terra/trails.js); package.mjs packs the
// records into cells.
//
//   java -Xmx8g -cp planetiler.jar:classes TrailsProfile \
//     --osm_path=osm/italy.osm.pbf --ways=out/italy.ways --output=tmp/unused.mbtiles
//
// Kept: ways in route=hiking|foot relations, plus ways with sac_scale or via
// ferrata tags. Per way:
//   rank  best hiking network of its routes: 4 iwn, 3 nwn, 2 rwn, 1 lwn/other, 0 none
//   refs  up to two route refs, most important first ("117/131A")
//   sac   sac_scale 1..6 (0 = untagged)
//   vf    1 for via ferrata (highway=via_ferrata or via_ferrata_scale)
// and a few of its nodes, in z14 tile units (4096 per z14 tile, 2^26 around the
// world, the base tiles' own grid): both ends, the node next to each end, and
// one inner node per z14 tile the way crosses (the one nearest its middle)
// with the node after it.
//
// highway=via_ferrata ways are not in the OpenFreeMap tiles at all (the
// OpenMapTiles schema has no class for them), so they also carry all their
// nodes and their name (or, when unnamed, their via ferrata route's name), and
// Terra adds them as lines of their own.
//
// Record (big endian): long way id, byte rank, byte sac, byte vf, byte own
// (1: all nodes follow), UTF refs, UTF name (empty unless own), int node count,
// 4 ints ends, 4 ints next-to-end nodes (only if more than two nodes), int
// witness count, 4 ints per witness (node, next node), then if own 2 ints per node.

import com.onthegomap.planetiler.FeatureCollector;
import com.onthegomap.planetiler.Planetiler;
import com.onthegomap.planetiler.Profile;
import com.onthegomap.planetiler.config.Arguments;
import com.onthegomap.planetiler.geo.GeometryException;
import com.onthegomap.planetiler.reader.SourceFeature;
import com.onthegomap.planetiler.reader.osm.OsmElement;
import com.onthegomap.planetiler.reader.osm.OsmRelationInfo;
import java.io.BufferedOutputStream;
import java.io.DataOutputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;

public class TrailsProfile implements Profile {
  static final Map<String, Integer> RANK = Map.of("iwn", 4, "nwn", 3, "rwn", 2, "lwn", 1);
  static final Map<String, Integer> SAC = Map.of("hiking", 1, "mountain_hiking", 2, "demanding_mountain_hiking", 3,
    "alpine_hiking", 4, "demanding_alpine_hiking", 5, "difficult_alpine_hiking", 6);
  static final double UNITS = 1 << 26;

  record Route(long id, int rank, String ref, String name) implements OsmRelationInfo {}
  static final java.util.regex.Pattern FERRATA_NAME = java.util.regex.Pattern.compile("ferrat|attrezzat|klettersteig", java.util.regex.Pattern.CASE_INSENSITIVE);

  final DataOutputStream out;
  long count = 0;

  TrailsProfile(DataOutputStream out) { this.out = out; }

  @Override
  public List<OsmRelationInfo> preprocessOsmRelation(OsmElement.Relation relation) {
    if (!relation.hasTag("type", "route") || !relation.hasTag("route", "hiking", "foot")) return null;
    Object network = relation.getTag("network"), ref = relation.getTag("ref"), name = relation.getTag("name");
    int rank = network == null ? 1 : RANK.getOrDefault(network.toString(), 1);
    return List.of(new Route(relation.id(), rank, ref == null ? "" : ref.toString().trim(), name == null ? "" : name.toString().trim()));
  }

  @Override
  public void processFeature(SourceFeature sf, FeatureCollector features) {
    if (sf.isPoint() || !sf.canBeLine() || !sf.hasTag("highway")) return;
    var routes = new ArrayList<Route>();
    for (var member : sf.relationInfo(Route.class)) routes.add(member.relation());
    Object sacTag = sf.getTag("sac_scale");
    int sac = sacTag == null ? 0 : SAC.getOrDefault(sacTag.toString(), 0);
    boolean vf = sf.hasTag("highway", "via_ferrata") || sf.hasTag("via_ferrata_scale");
    if (routes.isEmpty() && sac == 0 && !vf) return;
    int rank = routes.stream().mapToInt(Route::rank).max().orElse(0);
    // Labels: signpost numbers ("117", "131A") before codes ("CSG-T003_V26"),
    // then the more important network, then shorter refs.
    routes.sort(Comparator.<Route, Boolean>comparing(r -> r.ref().isEmpty() || !Character.isDigit(r.ref().charAt(0)))
      .thenComparing(Comparator.comparingInt(Route::rank).reversed())
      .thenComparingInt(r -> r.ref().length())
      .thenComparing(Route::ref));
    var refs = new LinkedHashSet<String>();
    for (var r : routes) if (!r.ref().isEmpty() && refs.size() < 2) refs.add(r.ref());
    org.locationtech.jts.geom.Coordinate[] c;
    try { c = sf.worldGeometry().getCoordinates(); } catch (GeometryException e) { return; }
    int n = c.length;
    if (n < 2) return;
    int[] x = new int[n], y = new int[n];
    for (int i = 0; i < n; i++) { x[i] = (int) Math.round(c[i].x * UNITS); y[i] = (int) Math.round(c[i].y * UNITS); }
    // Witnesses: per z14 tile, the inner node nearest the middle of the way.
    var witnesses = new LinkedHashMap<Long, Integer>();
    for (int i = 1; i < n - 1; i++) {
      long tile = ((long) (x[i] >> 12) << 20) | (y[i] >> 12);
      Integer best = witnesses.get(tile);
      if (best == null || Math.abs(i - (n - 1) / 2.0) < Math.abs(best - (n - 1) / 2.0)) witnesses.put(tile, i);
    }
    boolean own = sf.hasTag("highway", "via_ferrata");
    Object name = own ? sf.getTag("name") : null;
    // An unnamed via ferrata way takes its route's name ("Via ferrata dell'Amicizia"):
    // a route named as a via ferrata, else its only route (a ferrata stretch of a
    // long-distance trail is not named after the whole trail).
    if (own && (name == null || name.toString().isBlank())) {
      name = routes.stream().map(Route::name).filter(t -> FERRATA_NAME.matcher(t).find()).findFirst()
        .orElse(routes.size() == 1 ? routes.get(0).name() : null);
    }
    write(sf.id(), rank, sac, vf, own, String.join("/", refs), name == null ? "" : name.toString(), x, y, witnesses.values());
  }

  synchronized void write(long id, int rank, int sac, boolean vf, boolean own, String refs, String name, int[] x, int[] y, java.util.Collection<Integer> witnesses) {
    int n = x.length;
    try {
      out.writeLong(id); out.writeByte(rank); out.writeByte(sac); out.writeByte(vf ? 1 : 0); out.writeByte(own ? 1 : 0);
      out.writeUTF(refs); out.writeUTF(name.length() > 200 ? name.substring(0, 200) : name); out.writeInt(n);
      out.writeInt(x[0]); out.writeInt(y[0]); out.writeInt(x[n - 1]); out.writeInt(y[n - 1]);
      if (n > 2) { out.writeInt(x[1]); out.writeInt(y[1]); out.writeInt(x[n - 2]); out.writeInt(y[n - 2]); }
      out.writeInt(witnesses.size());
      for (int i : witnesses) { out.writeInt(x[i]); out.writeInt(y[i]); out.writeInt(x[i + 1]); out.writeInt(y[i + 1]); }
      if (own) for (int i = 0; i < n; i++) { out.writeInt(x[i]); out.writeInt(y[i]); }
      count++;
    } catch (IOException e) { throw new UncheckedIOException(e); }
  }

  @Override public String name() { return "Terra trails"; }
  @Override public String description() { return "Hiking-route membership and difficulty of OSM ways for Terra"; }
  @Override public String attribution() { return "© OpenStreetMap contributors"; }
  @Override public boolean isOverlay() { return true; }

  public static void main(String[] args) throws Exception {
    var arguments = Arguments.fromArgsOrConfigFile(args);
    Path ways = Path.of(arguments.getString("ways", "way records output", "out/trails.ways"));
    try (var out = new DataOutputStream(new BufferedOutputStream(new FileOutputStream(ways.toFile()), 1 << 20))) {
      var profile = new TrailsProfile(out);
      Planetiler.create(arguments)
        .setProfile(profile)
        .addOsmSource("osm", Path.of(arguments.getString("osm_path", "OSM input", "osm/input.osm.pbf")))
        .overwriteOutput(Path.of(arguments.getString("output", "unused tile output", "out/unused.mbtiles")))
        .run();
      System.out.println("Trail ways written: " + profile.count);
    }
  }
}
