const fs = require('fs');
const path = require('path');
const JavaScriptObfuscator = require('javascript-obfuscator');

const buildDir = path.join(__dirname, '..', 'build');

function obfuscateDir(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      obfuscateDir(full);
    } else if (entry.name.endsWith('.js')) {
      const code = fs.readFileSync(full, 'utf-8');
      const result = JavaScriptObfuscator.obfuscate(code, {
        compact: true,
        controlFlowFlattening: true,
        controlFlowFlatteningThreshold: 0.7,
        deadCodeInjection: true,
        deadCodeInjectionThreshold: 0.3,
        stringArray: true,
        stringArrayEncoding: ['rc4'],
        stringArrayThreshold: 0.8,
        splitStrings: true,
        splitStringsChunkLength: 8,
        renameGlobals: false
      });
      fs.writeFileSync(full, result.getObfuscatedCode(), 'utf-8');
    }
  }
}

obfuscateDir(buildDir);
console.log('Protected build JS files');
