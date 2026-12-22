import { appBoundaries } from "@ud-nexus/eslint-config/boundaries";
import config from "@ud-nexus/eslint-config/node";

export default [...config, ...appBoundaries("realtime")];
