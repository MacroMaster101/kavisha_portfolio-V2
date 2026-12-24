import { handleContributionsRequest } from '../server/github/contributions.js';

// GET /api/github-contributions: the contribution calendar behind the GitHub activity view.
export const config = {
  maxDuration: 15,
};

export default {
  fetch: handleContributionsRequest,
};
