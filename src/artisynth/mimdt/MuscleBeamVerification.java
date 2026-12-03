package mimdt;

import java.io.*;
import java.util.*;

import maspack.matrix.*;
import artisynth.core.femmodels.*;
import artisynth.core.materials.*;
import artisynth.core.mechmodels.*;
import artisynth.core.modelbase.*;
import artisynth.core.workspace.RootModel;

/**
 * MIM-DT P8 minimal verification: active fibre-reinforced FEM beam (ArtiSynth FemMuscleModel).
 *
 * Tet beam L x W x W, near-incompressible Mooney-Rivlin matrix + Blemker (2005) muscle material, fibres
 * along x. Proximal face fixed; distal face fixed ("isometric") or traction-free ("free").
 * Activation is ramped 0 -> a over [0, 0.5] s and held; the state at t_end is written to a text file.
 * Analytic check (isometric, lambda = optLambda): |F_reaction| ~ sigma_max * a * W^2.
 *
 * Args: -a <activation> -bc isometric|free -out <file> -res <n>
 */
public class MuscleBeamVerification extends RootModel {

   double act = 0.5; String bc = "isometric"; String out = "beam.txt"; int res = 4;
   double kappa = 1e7; String incomp = "off"; String soft = "element"; double kTendon = 2e4;
   ArrayList<AxialSpring> springs = new ArrayList<>();
   double L = 0.10, W = 0.02;
   FemMuscleModel fem; MechModel mech;
   ArrayList<FemNode3d> prox = new ArrayList<>(), dist = new ArrayList<>();

   public void build(String[] args) throws IOException {
      super.build(args);
      for (int i = 0; i < args.length - 1; i++) {
         if (args[i].equals("-a")) act = Double.parseDouble(args[i + 1]);
         if (args[i].equals("-bc")) bc = args[i + 1];
         if (args[i].equals("-out")) out = args[i + 1];
         if (args[i].equals("-res")) res = Integer.parseInt(args[i + 1]);
         if (args[i].equals("-kappa")) kappa = Double.parseDouble(args[i + 1]);
         if (args[i].equals("-incomp")) incomp = args[i + 1];
         if (args[i].equals("-soft")) soft = args[i + 1];
         if (args[i].equals("-ktendon")) kTendon = Double.parseDouble(args[i + 1]);
      }
      mech = new MechModel("mech");
      mech.setGravity(0, 0, 0);
      addModel(mech);
      fem = new FemMuscleModel("beam");
      FemFactory.createTetGrid(fem, L, W, W, 2 * res, res, res);
      fem.setDensity(1060);                                   // muscle density kg/m^3
      fem.setMaterial(new MooneyRivlinMaterial(500, 0, 0, 0, 0, kappa));   // c10 [Pa], bulk modulus kappa [Pa]
      fem.setSoftIncompMethod(soft.equals("nodal") ? FemModel.IncompMethod.NODAL : FemModel.IncompMethod.ELEMENT);
      if (incomp.equals("nodal")) fem.setIncompressible(FemModel.IncompMethod.NODAL);
      else if (incomp.equals("element")) fem.setIncompressible(FemModel.IncompMethod.ELEMENT);
      fem.setMuscleMaterial(new BlemkerMuscle(1.4, 1.0, 3e5, 0.05, 6.6)); // Blemker et al. 2005 defaults
      fem.setParticleDamping(20.0);
      fem.setStiffnessDamping(0.02);
      fem.setComputeNodalStress(true);
      mech.addModel(fem);
      double eps = 1e-6;
      for (FemNode3d n : fem.getNodes()) {
         if (n.getPosition().x < -L / 2 + eps) { n.setDynamic(false); prox.add(n); }
         else if (n.getPosition().x > L / 2 - eps) { dist.add(n); if (bc.equals("isometric")) n.setDynamic(false); }
      }
      if (bc.equals("spring")) {
         // compliant tendon/aponeurosis model: distal face rigidly tied to a plate (aponeurosis), the plate
         // restrained by 4 corner springs (total stiffness kTendon) anchored at their rest positions.
         RigidBody plate = RigidBody.createBox("plate", 0.002, W, W, 1060);
         plate.setPose(new RigidTransform3d(L / 2 + 0.001, 0, 0));
         mech.addRigidBody(plate);
         for (FemNode3d n : dist) mech.attachPoint(n, plate);
         double[][] cs = {{L / 2, W / 2, W / 2}, {L / 2, -W / 2, W / 2}, {L / 2, W / 2, -W / 2}, {L / 2, -W / 2, -W / 2}};
         for (double[] c : cs) {
            FrameMarker mk = mech.addFrameMarkerWorld(plate, new Point3d(c[0], c[1], c[2]));
            Particle anchor = new Particle(0.0, new Point3d(c[0], c[1], c[2]));
            anchor.setDynamic(false); mech.addParticle(anchor);
            AxialSpring sp = new AxialSpring(null, kTendon / 4.0, 0.0, 0.0);
            sp.setPoints(anchor, mk); mech.addAxialSpring(sp); springs.add(sp);
         }
      }
      MuscleBundle b = new MuscleBundle("fibres");
      for (FemElement3d e : fem.getElements()) b.addElement(e, Vector3d.X_UNIT);
      fem.addMuscleBundle(b);
      final MuscleBundle bundle = b;
      addController(new ControllerBase() {
         public void apply(double t0, double t1) { bundle.setExcitation(act * Math.min(1.0, t1 / 0.5)); }
      });
      addMonitor(new MonitorBase() {
         public void apply(double t0, double t1) {
            if (Math.abs(t1 - 2.0) < 1e-6) writeState(t1);
         }
      });
      setMaxStepSize(0.01);
   }

   Vector3d sumInternal(List<FemNode3d> nodes) {
      Vector3d f = new Vector3d();
      for (FemNode3d n : nodes) f.add(n.getInternalForce());
      return f;
   }

   void writeState(double t) {
      try (PrintWriter pw = new PrintWriter(new FileWriter(out))) {
         fem.updateVolume();
         double vmax = 0, velMax = 0;
         for (FemNode3d n : fem.getNodes()) { vmax = Math.max(vmax, n.getVonMisesStress()); velMax = Math.max(velMax, n.getVelocity().norm()); }
         Vector3d fp = sumInternal(prox), fd = sumInternal(dist);
         double minDetJ = Double.MAX_VALUE;
         for (FemElement3d e : fem.getElements()) {
            for (IntegrationPoint3d ip : e.getIntegrationPoints()) {
               // determinant of the deformation gradient at each integration point
               IntegrationData3d[] idata = e.getIntegrationData();
               Matrix3d F = new Matrix3d(); double detJ = ip.computeGradient(F, e.getNodes(), idata[ip.getNumber()].getInvJ0());
               minDetJ = Math.min(minDetJ, F.determinant());
            }
         }
         double distX = 0; for (FemNode3d n : dist) distX += n.getPosition().x - n.getRestPosition().x; distX /= dist.size();
         double maxDisp = 0; for (FemNode3d n : fem.getNodes()) maxDisp = Math.max(maxDisp, n.getDisplacement().norm());
         pw.printf(Locale.US, "time %.6f%nactivation %.6f%nbc %s%nres %d%nkappa_Pa %.3e%nincomp %s%nsoft_incomp %s%nnodes %d%nelements %d%n", t, act, bc, res, kappa, incomp, soft, fem.numNodes(), fem.numElements());
         pw.printf(Locale.US, "rest_volume_m3 %.9e%nvolume_m3 %.9e%nvolume_change_rel %.6e%n", fem.getRestVolume(), fem.getVolume(), fem.getVolume() / fem.getRestVolume() - 1);
         pw.printf(Locale.US, "reaction_prox_N %.6f %.6f %.6f%n", -fp.x, -fp.y, -fp.z);
         pw.printf(Locale.US, "reaction_dist_N %.6f %.6f %.6f%n", -fd.x, -fd.y, -fd.z);
         pw.printf(Locale.US, "analytic_isometric_force_N %.6f%n", 3e5 * act * W * W);
         if (bc.equals("spring")) {
            double fs = 0; for (AxialSpring sp : springs) fs += sp.getLength() * kTendon / 4.0;
            pw.printf(Locale.US, "tendon_force_N %.6f%nk_tendon_Npm %.1f%n", fs, kTendon);
         }
         // lateral bulging: max |y|,|z| of mid-length nodes relative to rest
         double bulge = 0; for (FemNode3d n : fem.getNodes()) if (Math.abs(n.getRestPosition().x) < L / (4.0 * res)) {
            double r0 = Math.max(Math.abs(n.getRestPosition().y), Math.abs(n.getRestPosition().z));
            double r1 = Math.max(Math.abs(n.getPosition().y), Math.abs(n.getPosition().z)); bulge = Math.max(bulge, r1 - r0); }
         pw.printf(Locale.US, "midsection_max_radial_bulge_m %.6e%n", bulge);
         pw.printf(Locale.US, "distal_mean_dx_m %.6e%nmax_node_disp_m %.6e%nmax_vonmises_Pa %.6f%nmax_node_speed_mps %.6e%nmin_detF %.6f%ninverted_elements %d%n",
            distX, maxDisp, vmax, velMax, minDetJ, fem.getNumInverted());
      } catch (IOException e) { throw new RuntimeException(e); }
   }
}
