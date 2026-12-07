// Terra trail layer: hiking-route membership and difficulty, from OSM extracts.
//
//   java -Xmx4g -cp bin/planetiler.jar TrailsProfile.java \
//     --osm_path=osm/centro.osm.pbf --output=out/centro.mbtiles
//
// One layer "trails", zoom 12 only (MapLibre overzooms it). Each line carries:
//   rank  best hiking network of its routes: 4 iwn, 3 nwn, 2 rwn, 1 lwn/other, 0 none
//   refs  up to two route refs, most important first ("117/131A")
//   sac   sac_scale 1..6 (0 = untagged)
//   vf    1 for via ferrata (highway=via_ferrata or via_ferrata_scale)
// Kept: ways in route=hiking|foot relations, plus ways with sac_scale or via ferrata tags.

import com.onthegomap.planetiler.FeatureCollector;
import com.onthegomap.planetiler.FeatureMerge;
import com.onthegomap.planetiler.Planetiler;
import com.onthegomap.planetiler.Profile;
import com.onthegomap.planetiler.VectorTile;
import com.onthegomap.planetiler.config.Arguments;
import com.onthegomap.planetiler.geo.GeometryException;
import com.onthegomap.planetiler.reader.SourceFeature;
import com.onthegomap.planetiler.reader.osm.OsmElement;
import com.onthegomap.planetiler.reader.osm.OsmRelationInfo;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;

public class TrailsProfile implements Profile {
  static final String LAYER = "trails";
  static final Map<String, Integer> RANK = Map.of("iwn", 4, "nwn", 3, "rwn", 2, "lwn", 1);
  static final Map<String, Integer> SAC = Map.of("hiking", 1, "mountain_hiking", 2, "demanding_mountain_hiking", 3,
    "alpine_hiking", 4, "demanding_alpine_hiking", 5, "difficult_alpine_hiking", 6);

  record Route(long id, int rank, String ref) implements OsmRelationInfo {}

  @Override
  public List<OsmRelationInfo> preprocessOsmRelation(OsmElement.Relation relation) {
    if (!relation.hasTag("type", "route") || !relation.hasTag("route", "hiking", "foot")) return null;
    Object network = relation.getTag("network"), ref = relation.getTag("ref");
    int rank = network == null ? 1 : RANK.getOrDefault(network.toString(), 1);
    return List.of(new Route(relation.id(), rank, ref == null ? "" : ref.toString().trim()));
  }

  @Override
  public void processFeature(SourceFeature sf, FeatureCollector features) {
    if (!sf.isPoint() && sf.canBeLine() && sf.hasTag("highway")) {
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
      features.line(LAYER)
        .setMinZoom(12).setMaxZoom(12)
        .setMinPixelSize(0).setPixelTolerance(0.2)
        .setAttr("rank", rank)
        .setAttr("refs", String.join("/", refs))
        .setAttr("sac", sac)
        .setAttr("vf", vf ? 1 : 0);
    }
  }

  @Override
  public List<VectorTile.Feature> postProcessLayerFeatures(String layer, int zoom, List<VectorTile.Feature> items) throws GeometryException {
    // Join consecutive ways with identical attributes: fewer, longer lines.
    return FeatureMerge.mergeLineStrings(items, 0, 0.2, 4);
  }

  @Override public String name() { return "Terra trails"; }
  @Override public String description() { return "Hiking-route membership and difficulty for Terra"; }
  @Override public String attribution() { return "© OpenStreetMap contributors"; }
  @Override public boolean isOverlay() { return true; }

  public static void main(String[] args) throws Exception {
    var arguments = Arguments.fromArgsOrConfigFile(args);
    Planetiler.create(arguments)
      .setProfile(new TrailsProfile())
      .addOsmSource("osm", Path.of(arguments.getString("osm_path", "OSM input", "osm/input.osm.pbf")))
      .overwriteOutput(Path.of(arguments.getString("output", "output", "out/trails.mbtiles")))
      .run();
  }
}
