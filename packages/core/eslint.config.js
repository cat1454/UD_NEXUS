import { coreBoundaries } from "@ud-nexus/eslint-config/boundaries";
import { allowLongFiles } from "@ud-nexus/eslint-config/file-size";
import config from "@ud-nexus/eslint-config/node";

export default [...config, ...coreBoundaries, allowLongFiles(["src/submission/link-check.ts"])];
