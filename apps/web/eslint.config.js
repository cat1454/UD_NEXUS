import config from "@ud-nexus/eslint-config/next";

const webConfig = [...config, { ignores: ["playwright-report/**", "test-results/**"] }];

export default webConfig;
