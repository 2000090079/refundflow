const fs = require('node:fs');
const path = require('node:path');

const DIRECTORY = path.join(__dirname, '../../../prompts');
const ACTIVE = { extract: 'v1', classify: 'v1', draft: 'v1' };

function load(name, version) {
  const text = fs.readFileSync(path.join(DIRECTORY, `${name}.${version}.md`), 'utf8');
  const parts = text.match(/^## System\n([\s\S]+?)\n## User\n([\s\S]+)$/);
  if (!parts) throw new Error(`Prompt ${name}.${version} needs a System and a User section`);
  return { version: `${name}.${version}`, system: parts[1].trim(), user: parts[2].trim() };
}

const prompts = Object.fromEntries(Object.entries(ACTIVE).map(([name, version]) => [name, load(name, version)]));

// Stops a message from closing the tag that marks it as data.
const asData = (text) => text.replace(/<\/?\s*customer_message\s*>/gi, '[tag removed]');

function buildMessages(name, values) {
  const { version, system, user } = prompts[name];
  const content = user.replace(/\{\{(\w+)\}\}/g, (_match, key) => {
    if (values[key] == null) throw new Error(`Prompt ${version} needs a value for ${key}`);
    return asData(String(values[key]));
  });
  return { version, messages: [{ role: 'system', content: system }, { role: 'user', content }] };
}

module.exports = { buildMessages };
