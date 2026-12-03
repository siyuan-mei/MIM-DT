// Former single-page sections and V1/V3 anchors map to their V4 homes (research page sections or the demo viewer).
export const LEGACY: Record<string, string> = {
  '#s0': '#fig1', '#demo': '#fig1', '#twin': 'demo/', '#hero': '#fig1', '#explore': 'demo/#x-anatomy',
  '#s1': '#q1', '#anatomy': '#q1', '#mri': '#q1', '#x-anatomy': 'demo/#x-anatomy',
  '#s2': '#q2', '#motion': '#q2', '#fusion': '#q2',
  '#s3': '#q3', '#deformation': '#q3', '#lab': 'demo/#x-lab', '#x-lab': 'demo/#x-lab',
  '#s4': '#q4', '#validation': '#q4', '#results': 'logs/',
  '#s5': '#pm', '#planning': '#pm', '#management': '#pm',
  '#overview': 'logs/#overview', '#findings': 'logs/#findings', '#limitations': 'logs/#limitations', '#repro': 'logs/#repro',
};
