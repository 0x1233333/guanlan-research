const webSession=Symbol('authenticated-web-session');
// Only the HTTP host sets this marker after its session/CSRF guard succeeds.
// A request header cannot supply it.
export function markWebSession(req,origin){req[webSession]=origin;}
export const hasWebSession=req=>typeof req[webSession]==='string';
export function isWorkspaceOrigin(req){return req.headers['sec-fetch-site']!=='cross-site'&&(!req.headers.origin||req.headers.origin===(req[webSession]||`http://${req.headers.host}`));}
