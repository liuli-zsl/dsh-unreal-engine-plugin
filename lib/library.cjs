const fs = require('node:fs')
const { isAbsolute, join, resolve } = require('node:path')

module.exports = function resolveLibrary(entry = join(__dirname, '..', 'skills', 'all-skills')) {
  try {
    const config = join(entry, 'library.json')
    let root = entry
    const metadata = fs.lstatSync(config, { throwIfNoEntry: false })
    if (metadata) {
      if (!metadata.isFile()) return {}
      const value = JSON.parse(fs.readFileSync(config, 'utf8')).root
      if (typeof value !== 'string' || !isAbsolute(value)) return {}
      root = resolve(value)
    }
    if (!fs.statSync(join(root, 'references', 'sources.json'), { throwIfNoEntry: false })?.isFile()) return {}
    const script = join(root, 'scripts', 'insights_mcp.py')
    return { root, insights: fs.statSync(script, { throwIfNoEntry: false })?.isFile() ? script : undefined }
  } catch {
    return {}
  }
}
