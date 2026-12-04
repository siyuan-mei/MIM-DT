// Former single-page sections and V1–V4 anchors map to their V5 homes. V4 #fig1 (paired render) is now Figure 2 (#paired) and V4 #fig2
// (method) is now Figure 1 (#method): legacy links keep reaching the same content whatever its current number.
export const LEGACY: Record<string, string> = {
  '#s0': '#paired', '#demo': '#paired', '#twin': 'demo/', '#hero': '#paired', '#fig1': '#paired', '#fig2': '#method', '#s0-h': '#paired', '#explore': 'demo/#x-anatomy',
  '#s1': '#q1', '#anatomy': '#q1', '#mri': '#q1', '#x-anatomy': 'demo/#x-anatomy',
  '#s2': '#q2', '#motion': '#q2', '#fusion': '#q2',
  '#s3': '#q3', '#deformation': '#q3', '#lab': 'demo/#x-lab', '#x-lab': 'demo/#x-lab',
  '#s4': '#q4', '#validation': '#q4', '#results': 'logs/',
  '#s5': '#pm', '#planning': '#pm', '#management': '#pm',
  '#overview': 'logs/#overview', '#findings': 'logs/#findings', '#limitations': 'logs/#limitations', '#repro': 'logs/#repro',
};
