import { appBoundaries } from "@ud-nexus/eslint-config/boundaries";
import config from "@ud-nexus/eslint-config/next";

const webConfig = [
  ...config,
  ...appBoundaries("web"),
  { ignores: ["playwright-report/**", "test-results/**"] },
];

export default webConfig;
