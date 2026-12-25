import { handleWeddingRequest } from './quote.js';

export default async function handler(req, res) {
  return handleWeddingRequest(req, res, 'checkout');
}
