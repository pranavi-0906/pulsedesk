import { account, checkRequest, authenticate } from '../auth.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  try {
    checkRequest(req);
    const data = await authenticate(req, res, req.body || {}, account());
    res.status(200).json(data);
  } catch (error) {
    res
      .status(error.status || 503)
      .json({ error: error.status ? error.message : 'Sign-in is unavailable.' });
  }
}
