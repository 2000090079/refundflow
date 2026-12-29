const fs = require('node:fs');
const path = require('node:path');
const YAML = require('yaml');

const source = fs.readFileSync(path.join(__dirname, '../openapi.yaml'), 'utf8');

// The full spec, or only the operations tagged for one caller, so Orchestrate
// and the chat import just the skills they are allowed to use.
function buildSpec(baseUrl, tag) {
  const spec = YAML.parse(source);
  spec.servers = [{ url: baseUrl.replace(/\/$/, '') }];
  if (!tag) return spec;

  for (const [route, methods] of Object.entries(spec.paths)) {
    for (const [method, operation] of Object.entries(methods)) {
      if (!operation.tags.includes(tag)) delete methods[method];
      else {
        operation.tags = [tag];
        operation.security = [{ apiKey: [] }];
      }
    }
    if (!Object.keys(methods).length) delete spec.paths[route];
  }
  delete spec.components.securitySchemes.staffSession;
  spec.tags = spec.tags.filter((t) => t.name === tag);

  // Drop schemas nothing refers to any more.
  const { schemas } = spec.components;
  for (let removed = true; removed; ) {
    const text = JSON.stringify(spec);
    const unused = Object.keys(schemas).filter((name) => !text.includes(`"#/components/schemas/${name}"`));
    unused.forEach((name) => delete schemas[name]);
    removed = unused.length > 0;
  }
  return spec;
}

module.exports = { buildSpec };
