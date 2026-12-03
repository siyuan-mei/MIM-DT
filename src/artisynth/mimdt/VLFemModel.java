package mimdt;

import java.io.*;
import java.util.*;

import maspack.matrix.*;
import maspack.geometry.*;
import artisynth.core.femmodels.*;
import artisynth.core.materials.*;
import artisynth.core.mechmodels.*;
import artisynth.core.modelbase.*;
import artisynth.core.workspace.RootModel;

/**
 * MIM-DT P8 Model B: activation-driven FEM of the MRI-derived vastus lateralis (ArtiSynth).
 *
 * Geometry (ground frame, m, MRI pose), tetrahedra, Laplacian fibre prior and attachment node sets are read
 * from files written by scripts/08b_vl_volume_mesh.py. Femur-fixed frame: proximal attachment nodes are
 * fixed; distal attachment nodes are tied to a rigid "aponeurosis plate" connected by 4 springs (total
 * stiffness kTendon, tendon compliance) to a kinematic patella body whose pose follows the OpenSim
 * patellofemoral kinematics D(knee) (file patella_motion.txt).
 * Protocol: [0, 0.5] s activation ramp 0 -> a; [0.5, 1.5] s hold; optional knee ramp 0 -> kneeMax over
 * [1.5, 1.5 + tKnee] s; states written at the end of the hold and at every 10 deg of knee flexion.
 * Args: -dir <in> -out <outdir> -a <activation> -kneeMax <deg> -tKnee <s> -kappa <Pa> -ktendon <N/m> -contact 0|1
 */
public class VLFemModel extends RootModel {
   String dir = ".", outDir = "."; double act = 0.0, kneeMax = 0.0, tKnee = 6.0, kappa = 1e7, kTendon = 2e5, c10 = 500;
   boolean contact = false; String tag = "run"; double dt = 0.01, tRamp = 0.5;
   FemMuscleModel fem; MechModel mech; RigidBody plate, patella;
   ArrayList<FemNode3d> prox = new ArrayList<>(), dist = new ArrayList<>();
   int[] surf2fem; ArrayList<AxialSpring> springs = new ArrayList<>();
   ArrayList<double[]> pmot = new ArrayList<>();
   RigidTransform3d D0inv; double nextKnee = 0; long wall0;
   PrintWriter log;

   static ArrayList<double[]> readRows(File f) throws IOException {
      ArrayList<double[]> rows = new ArrayList<>();
      try (BufferedReader br = new BufferedReader(new FileReader(f))) {
         String l; while ((l = br.readLine()) != null) {
            l = l.trim(); if (l.isEmpty()) continue;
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

   public void build(String[] args) throws IOException {
      super.build(args);
      for (int i = 0; i < args.length - 1; i++) {
         switch (args[i]) {
            case "-dir": dir = args[i + 1]; break;   case "-out": outDir = args[i + 1]; break;
            case "-a": act = Double.parseDouble(args[i + 1]); break;
            case "-kneeMax": kneeMax = Double.parseDouble(args[i + 1]); break;
            case "-tKnee": tKnee = Double.parseDouble(args[i + 1]); break;
            case "-kappa": kappa = Double.parseDouble(args[i + 1]); break;
            case "-c10": c10 = Double.parseDouble(args[i + 1]); break;
            case "-ktendon": kTendon = Double.parseDouble(args[i + 1]); break;
            case "-contact": contact = args[i + 1].equals("1"); break;
            case "-tag": tag = args[i + 1]; break;
            case "-dt": dt = Double.parseDouble(args[i + 1]); break;
            case "-tramp": tRamp = Double.parseDouble(args[i + 1]); break;
         }
      }
      new File(outDir).mkdirs();
      log = new PrintWriter(new FileWriter(new File(outDir, tag + "_log.txt")));
      mech = new MechModel("mech"); mech.setGravity(0, 0, 0); addModel(mech);
      fem = new FemMuscleModel("vl");
      ArrayList<double[]> nodes = readRows(new File(dir, "nodes.txt"));
      for (double[] p : nodes) fem.addNode(new FemNode3d(p[0], p[1], p[2]));
      ArrayList<double[]> el = readRows(new File(dir, "elems.txt"));
      ArrayList<double[]> fib = readRows(new File(dir, "fibres.txt"));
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
      fem.setComputeNodalStress(true);
      MuscleBundle bundle = new MuscleBundle("fibres");
      for (int i = 0; i < fem.numElements(); i++) {
         double[] f = fib.get(i); bundle.addElement(fem.getElement(i), new Vector3d(f[0], f[1], f[2]));
      }
      fem.addMuscleBundle(bundle);
      mech.addModel(fem);
      int nInvRest = fem.markInvertedRestElements(); log.printf("restInverted %d%n", nInvRest); log.flush(); System.out.println("restInverted " + nInvRest);
      for (double[] r : readRows(new File(dir, "prox_nodes.txt"))) { FemNode3d n = fem.getNode((int) r[0]); n.setDynamic(false); prox.add(n); }
      Point3d cd = new Point3d();
      for (double[] r : readRows(new File(dir, "dist_nodes.txt"))) { FemNode3d n = fem.getNode((int) r[0]); dist.add(n); cd.add(n.getPosition()); }
      cd.scale(1.0 / dist.size());
      ArrayList<double[]> s2f = readRows(new File(dir, "surface_to_fem.txt"));
      surf2fem = new int[s2f.size()]; for (int i = 0; i < surf2fem.length; i++) surf2fem[i] = (int) s2f.get(i)[0];
      // aponeurosis plate (dynamic) tied to distal nodes; kinematic patella body carrying spring anchors
      plate = RigidBody.createBox("aponeurosis", 0.01, 0.01, 0.01, 1060); plate.setPose(new RigidTransform3d(cd.x, cd.y, cd.z));
      mech.addRigidBody(plate);
      for (FemNode3d n : dist) mech.attachPoint(n, plate);
      patella = RigidBody.createBox("patella_kinematic", 0.01, 0.01, 0.01, 1000);
      patella.setPose(new RigidTransform3d()); patella.setDynamic(false); mech.addRigidBody(patella);
      double h = 0.012;
      double[][] off = {{h, 0, 0}, {-h, 0, 0}, {0, h, 0}, {0, -h, 0}};
      for (double[] o : off) {
         Point3d pw = new Point3d(cd.x + o[0], cd.y + o[1], cd.z + o[2]);
         FrameMarker mp = mech.addFrameMarkerWorld(plate, pw);
         FrameMarker ma = mech.addFrameMarkerWorld(patella, pw);
         AxialSpring sp = new AxialSpring(null, kTendon / 4.0, 0.0, 0.0); sp.setPoints(ma, mp);
         mech.addAxialSpring(sp); springs.add(sp);
      }
      if (contact) {
         PolygonalMesh femurMesh = new PolygonalMesh(new File(dir, "femur_ground.obj"));
         RigidBody femur = RigidBody.createFromMesh("femur", femurMesh, 1000, 1.0);
         femur.setDynamic(false); mech.addRigidBody(femur);
         mech.setCollisionBehavior(fem, femur, true, 0.0);
      }
      pmot = readRows(new File(dir, "patella_motion.txt"));
      D0inv = new RigidTransform3d(); D0inv.invert(toRT(pmot.get(0), 1));  // knee row 0 = MRI pose (0 deg)
      final MuscleBundle bnd = bundle;
      addController(new ControllerBase() {
         public void apply(double t0, double t1) {
            bnd.setExcitation(act * Math.min(1.0, t1 / tRamp));
            double k = kneeAt(t1);
            patella.setPose(patellaPose(k));
         }
      });
      addMonitor(new MonitorBase() {
         public void apply(double t0, double t1) {
            if (Math.abs(t1 - tHold()) < 1e-6) { writeState(t1, "hold"); wall0 = System.nanoTime(); nextKnee = 10; }
            if (kneeMax > 0 && t1 > tHold() + 1e-9 && kneeAt(t1) >= nextKnee - 1e-9 && nextKnee <= kneeMax + 1e-9) {
               writeState(t1, String.format(Locale.US, "knee%03d", (int) Math.round(nextKnee))); nextKnee += 10;
            }
         }
      });
      setMaxStepSize(dt);
      wall0 = System.nanoTime();
   }

   double tHold() { return Math.max(1.5, tRamp + 0.5); }   // end of the activation hold (1.5 s for the default 1 s ramp)
   double kneeAt(double t) { return (kneeMax <= 0 || t <= tHold()) ? 0.0 : Math.min(kneeMax, kneeMax * (t - tHold()) / tKnee); }

   RigidTransform3d patellaPose(double knee) {
      int i = 0; while (i < pmot.size() - 2 && pmot.get(i + 1)[0] <= knee) i++;
      double k0 = pmot.get(i)[0], k1 = pmot.get(i + 1)[0], s = Math.max(0, Math.min(1, (knee - k0) / (k1 - k0)));
      RigidTransform3d A = toRT(pmot.get(i), 1), B = toRT(pmot.get(i + 1), 1), T = new RigidTransform3d();
      T.interpolate(A, B, s);
      RigidTransform3d X = new RigidTransform3d(); X.mul(T, D0inv);   // relative to the MRI pose (row 0)
      return X;
   }

   void writeState(double t, String label) {
      try (PrintWriter pw = new PrintWriter(new FileWriter(new File(outDir, tag + "_" + label + ".txt")))) {
         fem.updateVolume();
         double vmax = 0, velMax = 0, minDetF = Double.MAX_VALUE, maxDetF = 0;
         for (FemNode3d n : fem.getNodes()) { vmax = Math.max(vmax, n.getVonMisesStress()); velMax = Math.max(velMax, n.getVelocity().norm()); }
         for (FemElement3d e : fem.getElements()) {
            IntegrationData3d[] idata = e.getIntegrationData();
            for (IntegrationPoint3d ip : e.getIntegrationPoints()) {
               Matrix3d F = new Matrix3d(); double j = ip.computeGradient(F, e.getNodes(), idata[ip.getNumber()].getInvJ0());
               minDetF = Math.min(minDetF, j); maxDetF = Math.max(maxDetF, j);
            }
         }
         Vector3d fp = new Vector3d(); for (FemNode3d n : prox) fp.add(n.getInternalForce());
         Vector3d ft = new Vector3d();
         for (AxialSpring sp : springs) { Vector3d u = new Vector3d(); u.sub(sp.getSecondPoint().getPosition(), sp.getFirstPoint().getPosition()); u.scale(kTendon / 4.0); ft.add(u); }
         double maxDisp = 0; for (FemNode3d n : fem.getNodes()) maxDisp = Math.max(maxDisp, n.getDisplacement().norm());
         pw.printf(Locale.US, "time %.6f%nlabel %s%nactivation %.6f%nknee_deg %.4f%nkappa_Pa %.3e%nc10_Pa %.1f%nk_tendon_Npm %.1f%ncontact %b%n",
            t, label, act, kneeAt(t), kappa, c10, kTendon, contact);
         pw.printf(Locale.US, "nodes %d%nelements %d%nrest_volume_m3 %.9e%nvolume_m3 %.9e%nvolume_change_rel %.6e%n", fem.numNodes(), fem.numElements(),
            fem.getRestVolume(), fem.getVolume(), fem.getVolume() / fem.getRestVolume() - 1);
         pw.printf(Locale.US, "reaction_prox_N %.6f %.6f %.6f%ntendon_force_N %.6f %.6f %.6f%n", -fp.x, -fp.y, -fp.z, ft.x, ft.y, ft.z);
         pw.printf(Locale.US, "max_node_disp_m %.6e%nmax_vonmises_Pa %.3f%nmax_node_speed_mps %.6e%nmin_detF %.6f%nmax_detF %.6f%ninverted_elements %d%nwall_s_since_hold %.3f%n",
            maxDisp, vmax, velMax, minDetF, maxDetF, fem.getNumInverted(), (System.nanoTime() - wall0) * 1e-9);
         pw.println("surface");
         for (int i = 0; i < surf2fem.length; i++) { Point3d p = fem.getNode(surf2fem[i]).getPosition(); pw.printf(Locale.US, "%.8f %.8f %.8f%n", p.x, p.y, p.z); }
      } catch (IOException e) { throw new RuntimeException(e); }
      log.printf(Locale.US, "wrote %s t=%.3f%n", label, t); log.flush();
   }
}
