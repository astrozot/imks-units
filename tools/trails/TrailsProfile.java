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
//   off   official grade (index in TerraTrails.OFFICIAL, 0 = none), from the
//         official networks in --official (tools/trails/official.mjs) that
//         run along the way (see OfficialIndex)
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
// Huts (--huts): tourism=alpine_hut (1), tourism=wilderness_hut (2: bivouacs,
// unstaffed huts) and amenity=shelter + shelter_type=basic_hut (3), as nodes or
// areas (a point on the area). The base map shows them only from z12-14; Terra
// shows them from z9 (terra/trails.js addHuts). Record (big endian): byte
// element type (0 node, 1 way, 2 relation), long id, byte kind, int ele (metres,
// HUT_NO_ELE if unknown), UTF name, UTF phone numbers (separated by ";", empty
// if none), int x, int y (z14 units).
//
// Way record (big endian): long way id, byte rank, byte sac, byte vf, byte own
// (1: all nodes follow), byte off, UTF refs, UTF name (empty unless own), int node count,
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

  final DataOutputStream out, huts;
  final OfficialIndex official;
  long count = 0, hutCount = 0;
  static final int HUT_NO_ELE = Integer.MIN_VALUE;
  static final java.util.regex.Pattern ELE = java.util.regex.Pattern.compile("^\\s*(-?\\d+(?:[.,]\\d+)?)\\s*(m|metres|meters)?\\s*$");

  TrailsProfile(DataOutputStream out, DataOutputStream huts, OfficialIndex official) { this.out = out; this.huts = huts; this.official = official; }

  static int hutKind(SourceFeature sf) {
    if (sf.hasTag("tourism", "alpine_hut")) return 1;
    if (sf.hasTag("tourism", "wilderness_hut")) return 2;
    if (sf.hasTag("amenity", "shelter") && sf.hasTag("shelter_type", "basic_hut")) return 3;
    return 0;
  }
  static int elevation(Object tag) {
    if (tag == null) return HUT_NO_ELE;
    var m = ELE.matcher(tag.toString());
    if (!m.matches()) return HUT_NO_ELE;
    double v = Double.parseDouble(m.group(1).replace(',', '.'));
    return v < -500 || v > 9000 ? HUT_NO_ELE : (int) Math.round(v);
  }
  // Every phone number tagged, landline first, each once.
  static String phones(SourceFeature sf) {
    var found = new LinkedHashMap<String, String>();
    for (String key : List.of("phone", "contact:phone", "mobile", "contact:mobile")) {
      Object value = sf.getTag(key);
      if (value == null) continue;
      for (String part : value.toString().split("[;,]")) {
        String text = part.trim(), digits = text.replaceAll("\\D", "");
        if (digits.length() >= 5 && text.length() <= 40) found.putIfAbsent(digits, text);
      }
    }
    return found.values().stream().limit(3).collect(java.util.stream.Collectors.joining(";"));
  }
  void hut(SourceFeature sf, int kind) {
    org.locationtech.jts.geom.Coordinate c;
    try {
      if (sf.isPoint()) c = sf.worldGeometry().getCoordinate();
      else if (sf.canBePolygon()) c = sf.pointOnSurface().getCoordinate();
      else return;
    } catch (GeometryException e) { return; }
    if (c == null) return;
    Object name = sf.getTag("name");
    String text = name == null ? "" : name.toString().trim();
    Object element = sf instanceof com.onthegomap.planetiler.reader.osm.OsmSourceFeature<?> osm ? osm.originalElement() : null;
    int type = element instanceof OsmElement.Relation ? 2 : element instanceof OsmElement.Way ? 1 : 0;
    writeHut(type, sf.id(), kind, elevation(sf.getTag("ele")), text.length() > 200 ? text.substring(0, 200) : text, phones(sf), (int) Math.round(c.x * UNITS), (int) Math.round(c.y * UNITS));
  }
  synchronized void writeHut(int type, long id, int kind, int ele, String name, String phone, int x, int y) {
    try {
      huts.writeByte(type); huts.writeLong(id); huts.writeByte(kind); huts.writeInt(ele); huts.writeUTF(name); huts.writeUTF(phone); huts.writeInt(x); huts.writeInt(y);
      hutCount++;
    } catch (IOException e) { throw new UncheckedIOException(e); }
  }

  // Roads no trail runs along.
  static final java.util.Set<String> NOT_WALKED = java.util.Set.of("motorway", "motorway_link", "trunk", "trunk_link",
    "construction", "proposed", "abandoned", "platform", "raceway", "bus_guideway", "razed");

  @Override
  public List<OsmRelationInfo> preprocessOsmRelation(OsmElement.Relation relation) {
    if (!relation.hasTag("type", "route") || !relation.hasTag("route", "hiking", "foot")) return null;
    Object network = relation.getTag("network"), ref = relation.getTag("ref"), name = relation.getTag("name");
    int rank = network == null ? 1 : RANK.getOrDefault(network.toString(), 1);
    return List.of(new Route(relation.id(), rank, ref == null ? "" : ref.toString().trim(), name == null ? "" : name.toString().trim()));
  }

  @Override
  public void processFeature(SourceFeature sf, FeatureCollector features) {
    int kind = huts == null ? 0 : hutKind(sf);
    if (kind > 0) { hut(sf, kind); return; }
    if (sf.isPoint() || !sf.canBeLine() || !sf.hasTag("highway")) return;
    var routes = new ArrayList<Route>();
    for (var member : sf.relationInfo(Route.class)) routes.add(member.relation());
    Object sacTag = sf.getTag("sac_scale");
    int sac = sacTag == null ? 0 : SAC.getOrDefault(sacTag.toString(), 0);
    boolean vf = sf.hasTag("highway", "via_ferrata") || sf.hasTag("via_ferrata_scale");
    if (routes.isEmpty() && sac == 0 && !vf && (official == null || NOT_WALKED.contains(sf.getTag("highway").toString()))) return;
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
    int off = official == null || NOT_WALKED.contains(sf.getTag("highway").toString()) ? 0 : official.grade(x, y);
    if (routes.isEmpty() && sac == 0 && !vf && off == 0) return;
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
    write(sf.id(), rank, sac, vf, own, off, String.join("/", refs), name == null ? "" : name.toString(), x, y, witnesses.values());
  }

  synchronized void write(long id, int rank, int sac, boolean vf, boolean own, int off, String refs, String name, int[] x, int[] y, java.util.Collection<Integer> witnesses) {
    int n = x.length;
    try {
      out.writeLong(id); out.writeByte(rank); out.writeByte(sac); out.writeByte(vf ? 1 : 0); out.writeByte(own ? 1 : 0); out.writeByte(off);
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
    String officialPath = arguments.getString("official", "graded official lines (tools/trails/official.mjs)", "");
    var official = officialPath.isEmpty() ? null : OfficialIndex.load(Path.of(officialPath));
    String hutsPath = arguments.getString("huts", "hut records output (none if empty)", "");
    try (var out = new DataOutputStream(new BufferedOutputStream(new FileOutputStream(ways.toFile()), 1 << 20));
         var huts = hutsPath.isEmpty() ? null : new DataOutputStream(new BufferedOutputStream(new FileOutputStream(hutsPath), 1 << 16))) {
      var profile = new TrailsProfile(out, huts, official);
      Planetiler.create(arguments)
        .setProfile(profile)
        .addOsmSource("osm", Path.of(arguments.getString("osm_path", "OSM input", "osm/input.osm.pbf")))
        .overwriteOutput(Path.of(arguments.getString("output", "unused tile output", "out/unused.mbtiles")))
        .run();
      System.out.println("Trail ways written: " + profile.count + ", huts: " + profile.hutCount);
      if (official != null) official.report();
    }
  }

  // Official trail lines (graded) and the matching of OSM ways to them. A way
  // takes the grade of the official lines that run along it: it is walked in
  // steps of STEP metres, and each step counts for the grade of the nearest
  // official segment within its line's radius (metres, set per source or line
  // by official.mjs, at most MAX_RADIUS) whose direction is within 30
  // degrees (so a crossing or a parallel road at a junction does not count).
  // The way gets the grade covering most of its length, if that covers at
  // least SHARE of it; a long way with mixed grades takes the main one.
  static final class OfficialIndex {
    static final double STEP = 5, MAX_RADIUS = 25, SHARE = 0.6, MIN_COS = Math.cos(Math.toRadians(30));
    final int[] start; final int[] xs, ys; final byte[] grades, radii;
    final org.locationtech.jts.index.strtree.STRtree tree = new org.locationtech.jts.index.strtree.STRtree();
    final java.util.concurrent.atomic.AtomicLongArray matchedMm = new java.util.concurrent.atomic.AtomicLongArray(256), matchedWays = new java.util.concurrent.atomic.AtomicLongArray(256);
    final java.util.concurrent.atomic.AtomicLong partialWays = new java.util.concurrent.atomic.AtomicLong(), nearMm = new java.util.concurrent.atomic.AtomicLong(), offGradeMm = new java.util.concurrent.atomic.AtomicLong(), missedMm = new java.util.concurrent.atomic.AtomicLong(), nearSamples = new java.util.concurrent.atomic.AtomicLong();

    OfficialIndex(int[] start, int[] xs, int[] ys, byte[] grades, byte[] radii) {
      this.start = start; this.xs = xs; this.ys = ys; this.grades = grades; this.radii = radii;
      for (int i = 0; i < grades.length; i++) {
        var env = new org.locationtech.jts.geom.Envelope();
        for (int j = start[i]; j < start[i + 1]; j++) env.expandToInclude(xs[j], ys[j]);
        tree.insert(env, i);
      }
      tree.build();
      bounds = (org.locationtech.jts.geom.Envelope) tree.getRoot().getBounds();
    }
    final org.locationtech.jts.geom.Envelope bounds;

    static OfficialIndex load(Path file) throws IOException {
      var in = new java.io.DataInputStream(new java.io.BufferedInputStream(new java.io.FileInputStream(file.toFile()), 1 << 20));
      var starts = new java.util.ArrayList<Integer>(); var grades = new java.io.ByteArrayOutputStream(); var radii = new java.io.ByteArrayOutputStream();
      int[] xs = new int[1 << 20], ys = new int[1 << 20]; int count = 0;
      try (in) {
        while (true) {
          int grade = in.read();
          if (grade < 0) break;
          int radius = in.read(), n = in.readInt();
          if (radius < 1 || radius > MAX_RADIUS) throw new IOException("Official line radius " + radius + " m");
          starts.add(count); grades.write(grade); radii.write(radius);
          if (count + n > xs.length) { int size = Math.max(xs.length * 2, count + n); xs = java.util.Arrays.copyOf(xs, size); ys = java.util.Arrays.copyOf(ys, size); }
          for (int i = 0; i < n; i++) { xs[count] = in.readInt(); ys[count] = in.readInt(); count++; }
        }
      }
      starts.add(count);
      int[] start = starts.stream().mapToInt(Integer::intValue).toArray();
      System.out.println("Official lines: " + (start.length - 1) + ", nodes: " + count);
      return new OfficialIndex(start, xs, ys, grades.toByteArray(), radii.toByteArray());
    }

    static double metresPerUnit(double y) {
      double lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * y / UNITS)));
      return 40075016.686 / UNITS * Math.cos(lat);
    }

    int grade(int[] x, int[] y) {
      int n = x.length;
      double scale = metresPerUnit(y[0]), radius = MAX_RADIUS / scale, step = STEP / scale;
      var box = new org.locationtech.jts.geom.Envelope();
      for (int i = 0; i < n; i++) box.expandToInclude(x[i], y[i]);
      box.expandBy(radius);
      if (!box.intersects(bounds)) return 0;
      var probe = new org.locationtech.jts.geom.Envelope();
      double[] byGrade = new double[256];
      double total = 0;
      for (int i = 1; i < n; i++) {
        double ax = x[i - 1], ay = y[i - 1], dx = x[i] - ax, dy = y[i] - ay, length = Math.hypot(dx, dy);
        if (length == 0) continue;
        total += length;
        int steps = Math.max(1, (int) Math.ceil(length / step));
        double ux = dx / length, uy = dy / length, piece = length / steps;
        for (int k = 0; k < steps; k++) {
          double px = ax + dx * (k + 0.5) / steps, py = ay + dy * (k + 0.5) / steps, best = Double.MAX_VALUE;
          int bestGrade = 0;
          probe.init(px - radius, px + radius, py - radius, py + radius);
          @SuppressWarnings("unchecked") List<Integer> near = tree.query(probe);
          for (int line : near) {
            double reach = Math.min(best, radii[line] / scale);
            for (int j = start[line] + 1; j < start[line + 1]; j++) {
              double bx = xs[j - 1], by = ys[j - 1], vx = xs[j] - bx, vy = ys[j] - by, l2 = vx * vx + vy * vy;
              if (l2 == 0) continue;
              // Cheap reject before the exact distance.
              if (px < Math.min(bx, xs[j]) - reach || px > Math.max(bx, xs[j]) + reach || py < Math.min(by, ys[j]) - reach || py > Math.max(by, ys[j]) + reach) continue;
              double t = Math.max(0, Math.min(1, ((px - bx) * vx + (py - by) * vy) / l2));
              double d = Math.hypot(px - bx - t * vx, py - by - t * vy);
              if (d >= reach) continue;
              if (Math.abs(ux * vx + uy * vy) / Math.sqrt(l2) < MIN_COS) continue;
              best = reach = d; bestGrade = grades[line] & 255;
            }
          }
          if (bestGrade > 0) { byGrade[bestGrade] += piece; nearMm.addAndGet(Math.round(best * scale * 1000)); nearSamples.incrementAndGet(); }
        }
      }
      int grade = 0;
      for (int g = 1; g < 256; g++) if (byGrade[g] > byGrade[grade]) grade = g;
      if (grade == 0) return 0;
      double along = 0; for (double v : byGrade) along += v;
      if (byGrade[grade] < SHARE * total) { partialWays.incrementAndGet(); missedMm.addAndGet(Math.round(along * scale * 1000)); return 0; }
      matchedMm.addAndGet(grade, Math.round(total * scale * 1000));
      offGradeMm.addAndGet(Math.round((total - byGrade[grade]) * scale * 1000));
      matchedWays.incrementAndGet(grade);
      return grade;
    }

    void report() {
      for (int g = 1; g < 256; g++) if (matchedWays.get(g) > 0)
        System.out.printf("Official grade %d: %d OSM ways, %.0f km%n", g, matchedWays.get(g), matchedMm.get(g) / 1e6);
      System.out.printf("Graded ways: %.0f km of their length not along an official line of their grade%n", offGradeMm.get() / 1e6);
      System.out.printf("Ways along official lines for less than the share: %d, %.0f km along official lines left ungraded%n", partialWays.get(), missedMm.get() / 1e6);
      System.out.printf("Mean offset of matched steps: %.2f m%n", nearSamples.get() == 0 ? 0 : nearMm.get() / 1000.0 / nearSamples.get());
    }
  }
}
