// Packs the product once per acceptance run, before any worker starts (journeys and E1 measure the tarball).
import { packedPackage } from '../helpers/sandbox.mjs';

export default function setup() {
  packedPackage({ fresh: true });
}
