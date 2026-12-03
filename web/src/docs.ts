// The former technical-documentation page (/docs/) moved into the Exp Logs page (/logs/), which keeps the same
// section ids (#documents, #trace, #overview, #validation, #findings, #limitations, #repro), so old anchors map 1:1.
// The inline script in docs/index.html normally redirects first; this module is the fallback.
location.replace('../logs/' + location.hash);
