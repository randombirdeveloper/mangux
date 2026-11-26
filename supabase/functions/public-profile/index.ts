import {
  handlePublicProfileRequest,
  type PublicProfileDeps,
  type PublicProfileLookupPort,
} from './handler';

const emptyLookup: PublicProfileLookupPort = {
  async findByHandle() {
    return null;
  },
};

const defaultDeps: PublicProfileDeps = {
  lookup: emptyLookup,
};

export function createPublicProfileFetchHandler(deps: PublicProfileDeps = defaultDeps) {
  return (request: Request): Promise<Response> => handlePublicProfileRequest(request, deps);
}

export default {
  fetch: createPublicProfileFetchHandler(defaultDeps),
};
