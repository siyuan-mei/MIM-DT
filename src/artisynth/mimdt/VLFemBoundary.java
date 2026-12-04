package mimdt;

import java.io.*;
import java.nio.*;
import java.nio.channels.FileChannel;
import java.util.*;

import maspack.matrix.*;
import artisynth.core.femmodels.*;
import artisynth.core.materials.*;
import artisynth.core.mechmodels.*;
import artisynth.core.modelbase.*;

/**
 * MIM-DT E30 boundary-model investigation. Same model, protocol and outputs as VLFemTrajectory (M3), with two optional changes:
 *
 *   -distal plate|distributed   distributed: no rigid aponeurosis plate; each distal VL node is tied to the kinematic distal target by
 *                               its own zero-length spring k_i = k_tendon * w_i (w = lumped-area weights, file -distW "node w"),
 *                               so the total translational stiffness equals the plate's 4 x k/4. Default: plate (= M3).
 *   -viDir <dir>                deformable vastus intermedius instead of the rigid obstacle (-obst must not be given): passive FEM muscle
 *                               (same Mooney-Rivlin c10/kappa, Blemker law, damping as the VL) built from <dir>/{nodes,elems,fibres}.txt;
 *                               origin nodes (orig_nodes.txt) fixed in the femur frame; insertion nodes (dist_springs.txt "node w") tied
 *                               to the same kinematic distal target by zero-length springs k_tendon * w. VL-VI and VI-femur contact:
 *                               frictionless, same compliance/damping as the M3 contacts.
 *   -viAct 0|1                  1 = VI excitation follows the recorded VL activation (co-activation sensitivity). Default 0 (passive).
 *
 * Extra outputs with -viDir: <tag>_vi_nodes.f32 (VI node positions per frame, float32 LE, m) and <tag>_vi.csv (VI quality, VI tendon
 * force, VI-femur contact). In <tag>_frames.csv, contact_obst_* is the VL-VI contact; plate_* is the distal-node centroid when
 * -distal distributed. Without any option the model is M3 (control run: must reproduce the deployed M3 pair).
 */
public class VLFemBoundary extends VLFemTrajectory {
   String distalMode = "plate", distW = null, viDir = null; boolean viAct = false;
   FemMuscleModel vi; MuscleBundle viBundle; CollisionResponse respViFemur = null;
   ArrayList<AxialSpring> viSprings = new ArrayList<>(); ArrayList<Double> viSpringK = new ArrayList<>();
   PrintWriter viCsv; FileChannel viOut; double viWorstJ = 1, viWorstT = 0; int viWorstElem = -1;

   @Override void parseExtra(String[] args) {
      for (int i = 0; i < args.length - 1; i++) {
         String v = args[i + 1];
         switch (args[i]) {
            case "-distal": distalMode = v; break; case "-distW": distW = v; break;
            case "-viDir": viDir = v; break; case "-viAct": viAct = v.equals("1"); break;
         }
      }
      if (!distalMode.equals("plate") && !distalMode.equals("distributed")) throw new IllegalArgumentException("-distal " + distalMode);
      if (distalMode.equals("distributed") && distW == null) throw new IllegalArgumentException("-distal distributed needs -distW");
      if (viDir != null && obstFile != null) throw new IllegalArgumentException("-viDir replaces -obst; give only one");
   }

   @Override void buildDistal(Point3d cd) {
      if (distalMode.equals("plate")) { super.buildDistal(cd); return; }
      patella = RigidBody.createBox("distal_target", 0.01, 0.01, 0.01, 1000); patella.setDynamic(false); mech.addRigidBody(patella);
      HashMap<Integer, Double> w = new HashMap<>(); double ws = 0;
      try { for (double[] r : readRows(new File(distW))) { w.put((int) r[0], r[1]); ws += r[1]; } } catch (IOException e) { throw new RuntimeException(e); }
      if (Math.abs(ws - 1) > 1e-4) throw new IllegalArgumentException("distal weights sum to " + ws);
      for (FemNode3d n : dist) {
         Double wi = w.get(n.getNumber());
         if (wi == null) throw new IllegalArgumentException("no weight for distal node " + n.getNumber());
         FrameMarker ma = mech.addFrameMarkerWorld(patella, new Point3d(n.getPosition()));
         AxialSpring sp = new AxialSpring(null, kTendon * wi, 0.0, 0.0); sp.setPoints(ma, n); mech.addAxialSpring(sp); springs.add(sp); springK.add(kTendon * wi);
      }
      if (w.size() != dist.size()) throw new IllegalArgumentException("weights for " + w.size() + " nodes, model has " + dist.size() + " distal nodes");
      log.printf(Locale.US, "E30 distal=distributed springs=%d k_total=%.1f%n", springs.size(), springK.stream().mapToDouble(Double::doubleValue).sum());
   }

   @Override Point3d distalPoint() {
      if (plate != null) return plate.getPosition();
      Point3d c = new Point3d(); for (FemNode3d n : dist) c.add(n.getPosition()); c.scale(1.0 / dist.size()); return c;
   }

   @Override void buildObstacles() throws IOException {
      super.buildObstacles();
      if (viDir == null) { log.printf("E30 vi=rigid-or-none distal=%s%n", distalMode); return; }
      File d = new File(viDir);
      vi = new FemMuscleModel("vi");
      for (double[] p : readRows(new File(d, "nodes.txt"))) vi.addNode(new FemNode3d(p[0], p[1], p[2]));
      ArrayList<double[]> el = readRows(new File(d, "elems.txt")), fib = readRows(new File(d, "fibres.txt"));
      for (double[] e : el) {
         FemNode3d a = vi.getNode((int) e[0]), b = vi.getNode((int) e[1]), c = vi.getNode((int) e[2]), q = vi.getNode((int) e[3]);
         TetElement t = new TetElement(a, b, c, q);
         if (t.computeRestVolumes() <= 0) t = new TetElement(a, c, b, q);
         vi.addElement(t);
      }
      vi.setDensity(1060);
      vi.setMaterial(new MooneyRivlinMaterial(c10, 0, 0, 0, 0, kappa));
      vi.setMuscleMaterial(new BlemkerMuscle(1.4, 1.0, 3e5, 0.05, 6.6));
      vi.setParticleDamping(20.0); vi.setStiffnessDamping(0.02);
      viBundle = new MuscleBundle("vi_fibres");
      for (int i = 0; i < vi.numElements(); i++) { double[] f = fib.get(i); viBundle.addElement(vi.getElement(i), new Vector3d(f[0], f[1], f[2])); }
      vi.addMuscleBundle(viBundle);
      mech.addModel(vi);
      int nFix = 0; for (double[] r : readRows(new File(d, "orig_nodes.txt"))) { vi.getNode((int) r[0]).setDynamic(false); nFix++; }
      double ws = 0; int nIns = 0;
      for (double[] r : readRows(new File(d, "dist_springs.txt"))) {
         FemNode3d n = vi.getNode((int) r[0]); if (!n.isDynamic()) continue;
         FrameMarker ma = mech.addFrameMarkerWorld(patella, new Point3d(n.getPosition()));
         AxialSpring sp = new AxialSpring(null, kTendon * r[1], 0.0, 0.0); sp.setPoints(ma, n); mech.addAxialSpring(sp);
         viSprings.add(sp); viSpringK.add(kTendon * r[1]); ws += r[1]; nIns++;
      }
      CollisionBehavior cb = mech.setCollisionBehavior(fem, vi, true, 0.0);
      if (compliance > 0) { cb.setCompliance(compliance); cb.setDamping(cdamping); }
      respObst = mech.setCollisionResponse(fem, vi);
      if (femurBody != null) {
         CollisionBehavior cf = mech.setCollisionBehavior(vi, femurBody, true, 0.0);
         if (compliance > 0) { cf.setCompliance(compliance); cf.setDamping(cdamping); }
         respViFemur = mech.setCollisionResponse(vi, femurBody);
      }
      log.printf(Locale.US, "E30 vi=deformable dir=%s viNodes %d viElements %d origin_fixed %d insertion_springs %d (w_sum %.5f) viAct %b distal=%s restInvertedVI %d%n",
         d.getName(), vi.numNodes(), vi.numElements(), nFix, nIns, ws, viAct, distalMode, vi.markInvertedRestElements());
      viOut = new FileOutputStream(new File(outDir, tag + "_vi_nodes.f32")).getChannel();
      viCsv = new PrintWriter(new FileWriter(new File(outDir, tag + "_vi.csv")));
      viCsv.println("frame,t_traj_s,vi_excitation,vi_volume_rel,vi_min_detF,vi_elem_min_detF,vi_n_inverted,vi_tendon_F_N,vi_contact_femur_N,n_contact_vi_femur");
      addMonitor(new MonitorBase() {                    // per-step VI quality: a VI failure is localised (time, element) like the VL's
         public void apply(double t0, double t1) {
            double[] j = viDetF();
            if (j[0] < viWorstJ) { viWorstJ = j[0]; viWorstElem = (int) j[1]; viWorstT = t1; }
            if (j[0] < 0.15) { log.printf(Locale.US, "viLowJ t=%.5f knee=%.3f a=%.4f viMinJ=%.5f viElem=%d%n", t1, curKnee, viAct ? curAct : 0.0, j[0], (int) j[1]); log.flush(); }
         }
      });
      if (viAct) addController(new ControllerBase() { public void apply(double t0, double t1) { setInputs(t1); viBundle.setExcitation(curAct); } });   // same a(t1) as the VL bundle
      log.flush();
   }

   double[] viDetF() {
      double mn = Double.MAX_VALUE; int arg = -1, ninv = 0; Matrix3d F = new Matrix3d();
      for (int k = 0; k < vi.numElements(); k++) {
         FemElement3d e = vi.getElement(k); IntegrationData3d[] idata = e.getIntegrationData(); boolean inv = false;
         for (IntegrationPoint3d ip : e.getIntegrationPoints()) {
            double j = ip.computeGradient(F, e.getNodes(), idata[ip.getNumber()].getInvJ0());
            if (j < mn) { mn = j; arg = k; } if (j <= 0) inv = true;
         }
         if (inv) ninv++;
      }
      return new double[] {mn, arg, ninv};
   }

   @Override void writeExtra(double t, double tau, int frameIndex) throws IOException {
      if (vi == null) return;
      vi.updateVolume();
      ByteBuffer bb = ByteBuffer.allocate(vi.numNodes() * 12).order(ByteOrder.LITTLE_ENDIAN);
      for (FemNode3d n : vi.getNodes()) { Point3d p = n.getPosition(); bb.putFloat((float) p.x).putFloat((float) p.y).putFloat((float) p.z); }
      bb.flip(); while (bb.hasRemaining()) viOut.write(bb);
      double[] j = viDetF();
      Vector3d ft = new Vector3d();
      for (int s = 0; s < viSprings.size(); s++) { AxialSpring sp = viSprings.get(s); Vector3d u = new Vector3d(); u.sub(sp.getSecondPoint().getPosition(), sp.getFirstPoint().getPosition()); u.scale(viSpringK.get(s)); ft.add(u); }
      int[] nf = {0}; Vector3d cf = contactSum(respViFemur, nf);
      viCsv.printf(Locale.US, "%d,%.5f,%.5f,%.6e,%.6f,%d,%d,%.5f,%.5f,%d%n", frameIndex, tau, viAct ? curAct : 0.0, vi.getVolume() / vi.getRestVolume() - 1,
         j[0], (int) j[1], (int) j[2], ft.norm(), cf.norm(), nf[0]);
      viCsv.flush(); if (viCsv.checkError()) throw new IOException("VI CSV write error at frame " + frameIndex);
   }

   @Override void closeExtra() {
      if (vi == null) return;
      log.printf(Locale.US, "E30 viWorstMinJ=%.5f viElem=%d at t=%.4f%n", viWorstJ, viWorstElem, viWorstT); log.flush();
      viCsv.flush(); if (viCsv.checkError()) throw new RuntimeException("VI CSV write error before COMPLETED");
      try { viOut.force(true); viOut.close(); } catch (IOException e) { throw new RuntimeException("VI payload close failed", e); }
      viCsv.close();
   }
}
