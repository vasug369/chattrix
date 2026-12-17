/**
 * Stamp the API version that served a request on the response, so a client
 * (and anyone reading logs) can tell which contract it got. Unversioned
 * `/api/...` paths are served by v1 and say so.
 */
export const apiVersion = (version) => (req, res, next) => {
  res.set('API-Version', version);
  next();
};

export default apiVersion;
