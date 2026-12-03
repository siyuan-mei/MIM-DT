package mimdt;

import java.io.*;
import java.util.*;

import artisynth.core.femmodels.*;

/**
 * MIM-DT E25 variant switch for the trajectory model (VLFemTrajectory): inherits the model, protocol and outputs unchanged
 * and only adds  -incomp AUTO|NODAL|ELEMENT|OFF  (soft-incompressibility formulation; numerical-formulation sensitivity).
 * Without -incomp it is identical to VLFemTrajectory.
 */
public class VLFemTrajDiag extends VLFemTrajectory {
   public void build(String[] args) throws IOException {
      super.build(args);
      String incomp = null;
      for (int i = 0; i < args.length - 1; i++) if (args[i].equals("-incomp")) incomp = args[i + 1];
      if (incomp != null) fem.setSoftIncompMethod(FemModel.IncompMethod.valueOf(incomp));
      log.printf("integrator %s maxStep %s%n", mech.getIntegrator(), getMaxStepSize());
      log.printf(Locale.US, "diag soft_incomp=%s (requested %s) dir=%s%n", fem.getSoftIncompMethod(), incomp, new File(dir).getName()); log.flush();
   }
}
