package mimdt;

import java.io.*;
import java.nio.*;
import java.nio.channels.FileChannel;
import java.util.*;

import maspack.matrix.*;
import maspack.geometry.*;
import artisynth.core.femmodels.*;
import artisynth.core.materials.*;
import artisynth.core.mechmodels.*;
import artisynth.core.modelbase.*;
import artisynth.core.workspace.RootModel;

/**
 * MIM-DT E17-E19: trajectory-driven FEM of the MRI-derived vastus lateralis (ArtiSynth).
 *
 * Same geometry, material, fibre prior and distal boundary as VLFemModel (femur-fixed frame; distal nodes tied to a rigid
 * aponeurosis plate, 4 springs to the kinematic distal target D(knee) from patella_motion.txt), but driven by a recorded
 * trajectory file with rows "t_s knee_deg activation" (activation = processed a(t), already filtered by first-order
 * activation dynamics in scripts/10; the FEM muscle bundle uses it directly, no further filtering).
 *
 * Protocol: preroll [0,P]: knee 0 -> q(0) (smoothstep), a = 0; settle [P,P+S]: knee q(0), a ramps 0 -> a(0);
 * trajectory t >= T0 = P+S: knee q(t-T0), a(t-T0) (linear interpolation of the recorded samples, no extrapolation).
 * Output every frameDt of trajectory time (and once at T0): all node positions (float32 little endian, ground frame, m)
 * to <tag>_nodes.f32 and one CSV row with forces/diagnostics to <tag>_frames.csv. Every solver step the minimum element
 * det F and its element index are tracked, so a failure is localized to the last step/element in <tag>_log.txt.
 *
 * E30: the distal boundary, obstacles and extra outputs are protected hooks (defaults unchanged); see VLFemBoundary.
 * Args: -dir -out -tag -traj <file> [-preroll 1.5] [-settle 0.5] [-frameDt 0.02] [-c10 500] [-kappa 1e7] [-ktendon 2e5]
 *       [-dt 0.002] [-contactFemur 0|1] [-obst <obj in ground frame>] [-prox <node file>] [-dist <node file>]
 *       [-compliance <m/N> -cdamping <Ns/m>] (compliant contact; 0 = hard constraint)
 */
public class VLFemTrajectory extends RootModel {
   String dir = ".", outDir = ".", tag = "traj", trajFile = null, obstFile = null, proxFile = null, distFile = null;
   double kappa = 1e7, kTendon = 2e5, c10 = 500, dt = 0.002, preroll = 1.5, settle = 0.5, frameDt = 0.02;
   boolean contactFemur = false; double compliance = 0, cdamping = 0;
   FemMuscleModel fem; MechModel mech; RigidBody plate, patella, femurBody = null, obstBody = null;
   CollisionResponse respFemur = null, respObst = null;
   ArrayList<FemNode3d> prox = new ArrayList<>(), dist = new ArrayList<>();
   ArrayList<AxialSpring> springs = new ArrayList<>(); ArrayList<Double> springK = new ArrayList<>();   // E30: per-spring stiffness (plate: k/4 each)
   ArrayList<double[]> pmot = new ArrayList<>(), traj = new ArrayList<>();
   RigidTransform3d D0inv; MuscleBundle bundle;
   double nextFrame = 0, tEnd, curKnee = 0, curAct = 0, stepMinJ = 1, worstMinJ = 1; int stepMinElem = -1, worstElem = -1, frame = 0;
   double worstT = 0; long wall0; boolean done = false;
   PrintWriter log, csv; FileChannel nodesOut;

   static ArrayList<double[]> readRows(File f) throws IOException {
      ArrayList<double[]> rows = new ArrayList<>();
      try (BufferedReader br = new BufferedReader(new FileReader(f))) {
         String l; while ((l = br.readLine()) != null) {
            l = l.trim(); if (l.isEmpty() || l.startsWith("#")) continue;
            String[] p = l.split("\\s+"); double[] r = new double[p.length];
            for (int i = 0; i < p.length; i++) r[i] = Double.parseDouble(p[i]); rows.add(r);
         }
      }
      return rows;
   }

   static RigidTransform3d toRT(double[] r, int off) {
      RigidTransform3d T = new RigidTransform3d();
      T.R.set(r[off], r[off + 1], r[off + 2], r[off + 4], r[off + 5], r[off + 6], r[off + 8], r[off + 9], r[off + 10]);
      T.p.set(r[off + 3], r[off + 7], r[off + 11]);
      return T;
   }

   RigidBody staticObstacle(String name, File obj) throws IOException {
      PolygonalMesh m = new PolygonalMesh(obj);
      RigidBody b = RigidBody.createFromMesh(name, m, 1000, 1.0);
      b.setDynamic(false); mech.addRigidBody(b);
      CollisionBehavior cb = mech.setCollisionBehavior(fem, b, true, 0.0);   // frictionless: normal contact, tangential freedom
      if (compliance > 0) { cb.setCompliance(compliance); cb.setDamping(cdamping); }      // compliant (penalty-like) contact
      return b;
   }

   public void build(String[] args) throws IOException {
      super.build(args);
      for (int i = 0; i < args.length - 1; i++) {
         String v = args[i + 1];
         switch (args[i]) {
            case "-dir": dir = v; break; case "-out": outDir = v; break; case "-tag": tag = v; break; case "-traj": trajFile = v; break;
            case "-preroll": preroll = Double.parseDouble(v); break; case "-settle": settle = Double.parseDouble(v); break;
            case "-frameDt": frameDt = Double.parseDouble(v); break; case "-kappa": kappa = Double.parseDouble(v); break;
            case "-c10": c10 = Double.parseDouble(v); break; case "-ktendon": kTendon = Double.parseDouble(v); break;
            case "-dt": dt = Double.parseDouble(v); break; case "-contactFemur": contactFemur = v.equals("1"); break;
            case "-obst": obstFile = v; break; case "-compliance": compliance = Double.parseDouble(v); break; case "-cdamping": cdamping = Double.parseDouble(v); break; case "-prox": proxFile = v; break; case "-dist": distFile = v; break;
         }
      }
      parseExtra(args);
      new File(outDir).mkdirs();
      log = new PrintWriter(new FileWriter(new File(outDir, tag + "_log.txt")));
      csv = new PrintWriter(new FileWriter(new File(outDir, tag + "_frames.csv")));
      nodesOut = new FileOutputStream(new File(outDir, tag + "_nodes.f32")).getChannel();
      traj = readRows(new File(trajFile));
      tEnd = preroll + settle + traj.get(traj.size() - 1)[0];
      mech = new MechModel("mech"); mech.setGravity(0, 0, 0); addModel(mech);
      fem = new FemMuscleModel("vl");
      for (double[] p : readRows(new File(dir, "nodes.txt"))) fem.addNode(new FemNode3d(p[0], p[1], p[2]));
      ArrayList<double[]> el = readRows(new File(dir, "elems.txt")), fib = readRows(new File(dir, "fibres.txt"));
      for (double[] e : el) {
         FemNode3d a = fem.getNode((int) e[0]), b = fem.getNode((int) e[1]), c = fem.getNode((int) e[2]), d = fem.getNode((int) e[3]);
         TetElement t = new TetElement(a, b, c, d);
         if (t.computeRestVolumes() <= 0) t = new TetElement(a, c, b, d);
         fem.addElement(t);
      }
      fem.setDensity(1060);
      fem.setMaterial(new MooneyRivlinMaterial(c10, 0, 0, 0, 0, kappa));
      fem.setMuscleMaterial(new BlemkerMuscle(1.4, 1.0, 3e5, 0.05, 6.6));
      fem.setParticleDamping(20.0); fem.setStiffnessDamping(0.02);
      bundle = new MuscleBundle("fibres");
      for (int i = 0; i < fem.numElements(); i++) { double[] f = fib.get(i); bundle.addElement(fem.getElement(i), new Vector3d(f[0], f[1], f[2])); }
      fem.addMuscleBundle(bundle);
      mech.addModel(fem);
      log.printf("restInverted %d%n", fem.markInvertedRestElements());
      File pf = proxFile != null ? new File(proxFile) : new File(dir, "prox_nodes.txt");
      File df = distFile != null ? new File(distFile) : new File(dir, "dist_nodes.txt");
      for (double[] r : readRows(pf)) { FemNode3d n = fem.getNode((int) r[0]); n.setDynamic(false); prox.add(n); }
      Point3d cd = new Point3d();
      for (double[] r : readRows(df)) { FemNode3d n = fem.getNode((int) r[0]); if (!n.isDynamic()) continue; dist.add(n); cd.add(n.getPosition()); }
      cd.scale(1.0 / dist.size());
      buildDistal(cd);
      buildObstacles();
      pmot = readRows(new File(dir, "patella_motion.txt"));
      D0inv = new RigidTransform3d(); D0inv.invert(toRT(pmot.get(0), 1));
      log.printf("incompressibility soft=%s hard=%s (model setting %s)%n", FemModel3d.DEFAULT_SOFT_INCOMP, FemModel3d.DEFAULT_HARD_INCOMP, fem.getIncompressible());
      log.printf(Locale.US, "contact compliance %.3e m/N damping %.3e Ns/m c10 %.1f kappa %.3e ktendon %.1f dt %.4f%n", compliance, cdamping, c10, kappa, kTendon, dt);
      log.printf(Locale.US, "nodes %d elements %d prox %d dist %d contactFemur %b obst %s traj %s samples %d tEnd %.4f%n", fem.numNodes(), fem.numElements(),
         prox.size(), dist.size(), contactFemur, obstFile, trajFile, traj.size(), tEnd);
      log.flush();
      csv.println("frame,t_sim_s,t_traj_s,knee_deg,activation,volume_rel,min_detF,max_detF,elem_min_detF,n_inverted,tendon_Fx,tendon_Fy,tendon_Fz,tendon_F_N,"
         + "prox_Rx,prox_Ry,prox_Rz,contact_femur_Fx,contact_femur_Fy,contact_femur_Fz,contact_obst_Fx,contact_obst_Fy,contact_obst_Fz,n_contact_femur,n_contact_obst,"
         + "plate_x,plate_y,plate_z,max_node_speed_mps,wall_s");
      addController(new ControllerBase() {
         public void apply(double t0, double t1) { setInputs(t1); bundle.setExcitation(curAct); patella.setPose(patellaPose(curKnee)); }
      });
      addMonitor(new MonitorBase() {
         public void apply(double t0, double t1) {
            trackMinJ(t1);
            double T0 = preroll + settle;
            if (t1 >= T0 - 1e-9 && t1 - T0 >= nextFrame - 1e-9 && t1 <= tEnd + 1e-9) { writeFrame(t1, t1 - T0); nextFrame += frameDt; }
            if (t1 >= tEnd - 1e-9 && !done) {
               done = true;
               // E26: all frame data are flushed and closed (errors propagate) BEFORE the single terminal COMPLETED marker is written
               csv.flush(); if (csv.checkError()) throw new RuntimeException("CSV write error before COMPLETED");
               try { nodesOut.force(true); nodesOut.close(); } catch (IOException e) { throw new RuntimeException("node payload close failed", e); }
               csv.close(); closeExtra();
               log.printf(Locale.US, "COMPLETED t=%.4f frames=%d worstMinJ=%.5f elem=%d at t=%.4f wall=%.1f%n", t1, frame, worstMinJ, worstElem, worstT, (System.nanoTime() - wall0) * 1e-9);
               log.flush();
            }
         }
      });
      setMaxStepSize(dt);
      wall0 = System.nanoTime();
   }

   static double smooth(double s) { s = Math.max(0, Math.min(1, s)); return s * s * (3 - 2 * s); }

   double[] trajAt(double tau) {
      if (tau <= traj.get(0)[0]) return traj.get(0);
      int lo = 0, hi = traj.size() - 1;
      if (tau >= traj.get(hi)[0]) return traj.get(hi);
      while (hi - lo > 1) { int m = (lo + hi) >> 1; if (traj.get(m)[0] <= tau) lo = m; else hi = m; }
      double[] A = traj.get(lo), B = traj.get(hi); double s = (tau - A[0]) / (B[0] - A[0]);
      return new double[] {tau, A[1] + s * (B[1] - A[1]), A[2] + s * (B[2] - A[2])};
   }

   void setInputs(double t) {
      double[] r0 = traj.get(0);
      if (t < preroll) { curKnee = r0[1] * smooth(t / preroll); curAct = 0; }
      else if (t < preroll + settle) { curKnee = r0[1]; curAct = r0[2] * smooth((t - preroll) / settle); }
      else { double[] r = trajAt(t - preroll - settle); curKnee = r[1]; curAct = r[2]; }
   }

   RigidTransform3d patellaPose(double knee) {
      int i = 0; while (i < pmot.size() - 2 && pmot.get(i + 1)[0] <= knee) i++;
      double k0 = pmot.get(i)[0], k1 = pmot.get(i + 1)[0], s = Math.max(0, Math.min(1, (knee - k0) / (k1 - k0)));
      RigidTransform3d A = toRT(pmot.get(i), 1), B = toRT(pmot.get(i + 1), 1), T = new RigidTransform3d();
      T.interpolate(A, B, s);
      RigidTransform3d X = new RigidTransform3d(); X.mul(T, D0inv); return X;
   }

   double[] detFRange() {
      double mn = Double.MAX_VALUE, mx = 0; int arg = -1; Matrix3d F = new Matrix3d();
      for (int k = 0; k < fem.numElements(); k++) {
         FemElement3d e = fem.getElement(k); IntegrationData3d[] idata = e.getIntegrationData();
         for (IntegrationPoint3d ip : e.getIntegrationPoints()) {
            double j = ip.computeGradient(F, e.getNodes(), idata[ip.getNumber()].getInvJ0());
            if (j < mn) { mn = j; arg = k; } mx = Math.max(mx, j);
         }
      }
      return new double[] {mn, mx, arg};
   }

   void trackMinJ(double t) {
      double[] r = detFRange(); stepMinJ = r[0]; stepMinElem = (int) r[2];
      if (r[0] < worstMinJ) { worstMinJ = r[0]; worstElem = (int) r[2]; worstT = t; }
      if (r[0] < 0.15) { log.printf(Locale.US, "lowJ t=%.5f knee=%.3f a=%.4f minJ=%.5f elem=%d%n", t, curKnee, curAct, r[0], (int) r[2]); log.flush(); }
   }

   Vector3d contactSum(CollisionResponse r, int[] n) {
      Vector3d f = new Vector3d(); n[0] = 0;
      if (r == null) return f;
      for (ContactData c : r.getContactData()) { f.add(c.getContactForce()); n[0]++; }
      return f;
   }

   void writeFrame(double t, double tau) {
      if (done) return;                                                                  // nothing is written after the COMPLETED marker
      try {
         fem.updateVolume();
         ByteBuffer bb = ByteBuffer.allocate(fem.numNodes() * 12).order(ByteOrder.LITTLE_ENDIAN);
         double vmax = 0;
         for (FemNode3d n : fem.getNodes()) { Point3d p = n.getPosition(); bb.putFloat((float) p.x).putFloat((float) p.y).putFloat((float) p.z); vmax = Math.max(vmax, n.getVelocity().norm()); }
         bb.flip(); while (bb.hasRemaining()) nodesOut.write(bb);   // E26: FileChannel.write may write fewer bytes than requested
         double[] jr = detFRange();
         Vector3d fp = new Vector3d(); for (FemNode3d n : prox) fp.add(n.getInternalForce());
         Vector3d ft = new Vector3d();
         for (int s = 0; s < springs.size(); s++) { AxialSpring sp = springs.get(s); Vector3d u = new Vector3d(); u.sub(sp.getSecondPoint().getPosition(), sp.getFirstPoint().getPosition()); u.scale(springK.get(s)); ft.add(u); }
         int[] nf = {0}, no = {0}; Vector3d cf = contactSum(respFemur, nf), co = contactSum(respObst, no);
         Point3d pp = distalPoint();
         csv.printf(Locale.US, "%d,%.5f,%.5f,%.4f,%.5f,%.6e,%.6f,%.6f,%d,%d,%.5f,%.5f,%.5f,%.5f,%.5f,%.5f,%.5f,%.5f,%.5f,%.5f,%.5f,%.5f,%.5f,%d,%d,%.7f,%.7f,%.7f,%.4e,%.2f%n",
            frame, t, tau, curKnee, curAct, fem.getVolume() / fem.getRestVolume() - 1, jr[0], jr[1], (int) jr[2], fem.getNumInverted(),
            ft.x, ft.y, ft.z, ft.norm(), -fp.x, -fp.y, -fp.z, cf.x, cf.y, cf.z, co.x, co.y, co.z, nf[0], no[0], pp.x, pp.y, pp.z, vmax,
            (System.nanoTime() - wall0) * 1e-9);
         writeExtra(t, tau, frame);
         frame++;
         csv.flush(); if (csv.checkError()) throw new IOException("CSV write error at frame " + frame);
         if (frame % 50 == 0) { log.printf(Locale.US, "frame %d tau=%.3f knee=%.2f a=%.3f minJ=%.4f%n", frame, tau, curKnee, curAct, jr[0]); log.flush(); }
      } catch (IOException e) { throw new RuntimeException(e); }
   }

   // ---- E30 hooks (defaults = the M3 model exactly; VLFemBoundary overrides them) ----
   void parseExtra(String[] args) {}
   /** distal boundary: rigid aponeurosis plate (distal nodes attached), 4 springs k/4 to the kinematic distal target */
   void buildDistal(Point3d cd) {
      plate = RigidBody.createBox("aponeurosis", 0.01, 0.01, 0.01, 1060); plate.setPose(new RigidTransform3d(cd.x, cd.y, cd.z));
      mech.addRigidBody(plate);
      for (FemNode3d n : dist) mech.attachPoint(n, plate);
      patella = RigidBody.createBox("distal_target", 0.01, 0.01, 0.01, 1000); patella.setDynamic(false); mech.addRigidBody(patella);
      double h = 0.012; double[][] off = {{h, 0, 0}, {-h, 0, 0}, {0, h, 0}, {0, -h, 0}};
      for (double[] o : off) {
         Point3d pw = new Point3d(cd.x + o[0], cd.y + o[1], cd.z + o[2]);
         FrameMarker mp = mech.addFrameMarkerWorld(plate, pw), ma = mech.addFrameMarkerWorld(patella, pw);
         AxialSpring sp = new AxialSpring(null, kTendon / 4.0, 0.0, 0.0); sp.setPoints(ma, mp); mech.addAxialSpring(sp); springs.add(sp); springK.add(kTendon / 4.0);
      }
   }
   void buildObstacles() throws IOException {
      if (contactFemur) { femurBody = staticObstacle("femur", new File(dir, "femur_ground.obj")); respFemur = mech.setCollisionResponse(fem, femurBody); }
      if (obstFile != null) { obstBody = staticObstacle("obstacle", new File(obstFile)); respObst = mech.setCollisionResponse(fem, obstBody); }
   }
   Point3d distalPoint() { return plate.getPosition(); }
   void writeExtra(double t, double tau, int frameIndex) throws IOException {}
   void closeExtra() {}
}
