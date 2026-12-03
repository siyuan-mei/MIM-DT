package mimdt;

import java.io.*;
import java.util.*;

import maspack.matrix.*;
import artisynth.core.femmodels.*;
import artisynth.core.mechmodels.*;
import artisynth.core.modelbase.*;

/**
 * MIM-DT E23/E24 diagnostics wrapper of the V1 model (VLFemModel). The mechanics, inputs and protocol are inherited
 * unchanged (same build(), controller and state output); this class only ADDS read-only per-step diagnostics and a few
 * explicitly named, one-at-a-time variant switches. Defaults reproduce VLFemModel exactly.
 *
 * Per solver step (monitor, read-only) a row in <tag>_steps.csv: t, excitation, min element det F (integration point) and
 * its element, number of elements with J <= 0, rest-volume fraction of elements with J < 0.2, J of watched elements, relative volume, tendon spring force, proximal
 * reaction. On the first step with an inverted element the list of inverted elements is written to <tag>_inverted.txt.
 * "COMPLETED" is logged once when t reaches -tEnd (default: end of the activation hold).
 *
 * Extra args: -watch i,j,k   elements whose J is logged every step
 *             -incomp AUTO|NODAL|ELEMENT|OFF   soft-incompressibility formulation (numerical-formulation sensitivity)
 *             -noAbort 1     do not abort on inverted elements (DIAGNOSTIC ONLY: such runs are never results)
 *             -tEnd <s>      time at which COMPLETED is logged
 */
public class VLFemDiag extends VLFemModel {
   int[] watch = new int[0]; String incomp = null; boolean noAbort = false; double tEndDiag = -1;
   PrintWriter steps; boolean invWritten = false, completed = false; double worstJ = 1e9, worstT = 0; int worstE = -1;

   public void build(String[] args) throws IOException {
      super.build(args);
      for (int i = 0; i < args.length - 1; i++) {
         String v = args[i + 1];
         switch (args[i]) {
            case "-watch": { String[] p = v.split(","); watch = new int[p.length]; for (int k = 0; k < p.length; k++) watch[k] = Integer.parseInt(p[k].trim()); break; }
            case "-incomp": incomp = v; break;
            case "-noAbort": noAbort = v.equals("1"); break;
            case "-tEnd": tEndDiag = Double.parseDouble(v); break;
         }
      }
      if (tEndDiag <= 0) tEndDiag = (kneeMax > 0) ? tHold() + tKnee : tHold();
      if (incomp != null) fem.setSoftIncompMethod(FemModel.IncompMethod.valueOf(incomp));
      if (noAbort) { fem.setAbortOnInvertedElements(false); fem.setWarnOnInvertedElements(true); }
      log.printf(Locale.US, "diag soft_incomp=%s (requested %s) abortOnInverted=%b watch=%s tEnd=%.4f nodes=%d elems=%d prox=%d dist=%d dir=%s%n",
         fem.getSoftIncompMethod(), incomp, fem.isAbortOnInvertedElements(), Arrays.toString(watch), tEndDiag, fem.numNodes(), fem.numElements(),
         prox.size(), dist.size(), new File(dir).getName());
      log.printf("integrator %s maxStep %s%n", mech.getIntegrator(), getMaxStepSize());
      log.flush();
      steps = new PrintWriter(new FileWriter(new File(outDir, tag + "_steps.csv")));
      StringBuilder h = new StringBuilder("t_s,excitation,min_J,elem_min_J,n_J_le0,bad_volfrac_J_lt_0.2,volume_rel,tendon_F_N,prox_R_N");
      for (int e : watch) h.append(",J_").append(e);
      steps.println(h);
      addMonitor(new MonitorBase() {
         public void apply(double t0, double t1) { diagStep(t1); }
      });
   }

   double elemMinJ(FemElement3d e, Matrix3d F) {
      IntegrationData3d[] idata = e.getIntegrationData(); double mn = Double.MAX_VALUE;
      for (IntegrationPoint3d ip : e.getIntegrationPoints()) mn = Math.min(mn, ip.computeGradient(F, e.getNodes(), idata[ip.getNumber()].getInvJ0()));
      return mn;
   }

   void diagStep(double t) {
      Matrix3d F = new Matrix3d(); double mn = Double.MAX_VALUE; int arg = -1, nInv = 0; ArrayList<Integer> inv = new ArrayList<>();
      double[] Je = new double[fem.numElements()]; double vBad = 0, vAll = 0;
      for (int k = 0; k < fem.numElements(); k++) {
         double j = elemMinJ(fem.getElement(k), F); Je[k] = j; double rv = fem.getElement(k).getRestVolume(); vAll += rv; if (j < 0.2) vBad += rv;
         if (j < mn) { mn = j; arg = k; }
         if (j <= 0) { nInv++; inv.add(k); }
      }
      if (mn < worstJ) { worstJ = mn; worstE = arg; worstT = t; }
      fem.updateVolume();
      Vector3d fp = new Vector3d(); for (FemNode3d n : prox) fp.add(n.getInternalForce());
      Vector3d ft = new Vector3d();
      for (AxialSpring sp : springs) { Vector3d u = new Vector3d(); u.sub(sp.getSecondPoint().getPosition(), sp.getFirstPoint().getPosition()); u.scale(kTendon / 4.0); ft.add(u); }
      double ex = act * Math.min(1.0, t / tRamp);
      StringBuilder r = new StringBuilder(String.format(Locale.US, "%.5f,%.6f,%.6e,%d,%d,%.6e,%.6e,%.5f,%.5f", t, ex, mn, arg, nInv, vBad / vAll,
         fem.getVolume() / fem.getRestVolume() - 1, ft.norm(), fp.norm()));
      for (int e : watch) r.append(String.format(Locale.US, ",%.6e", Je[e]));
      steps.println(r); steps.flush();
      if (nInv > 0 && !invWritten) {
         invWritten = true;
         try (PrintWriter pw = new PrintWriter(new FileWriter(new File(outDir, tag + "_inverted.txt")))) {
            pw.printf(Locale.US, "# first step with inverted elements: t=%.5f excitation=%.5f n=%d (elem minJ)%n", t, ex, nInv);
            for (int k : inv) pw.printf(Locale.US, "%d %.6e%n", k, Je[k]);
         } catch (IOException e) { throw new RuntimeException(e); }
         log.printf(Locale.US, "firstInverted t=%.5f excitation=%.5f n=%d%n", t, ex, nInv); log.flush();
      }
      if (!completed && t >= tEndDiag - 1e-9) {
         completed = true;
         log.printf(Locale.US, "%s t=%.4f worstMinJ=%.6e elem=%d at t=%.5f%n", invWritten ? "COMPLETED_WITH_INVERSION(diagnostic, not a result)" : "COMPLETED",
            t, worstJ, worstE, worstT);
         log.flush();
      }
   }
}
