// Rebuild only from the public Bricks4Agent barrel and its published CSS.
// Both sibling repositories are needed only to refresh the vendored runtime.
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const pin = '4bedb0b9cd8443a9666b8565d7e87f34af1d1be8';
const pdfHash = '9d6bc190d2a458fad487a7da46b69b862b763ae750134c7c05a2cff1de6e3863';
const lock = 'vendor/sources.json';
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
if (process.argv.includes('--check')) {
  const record = JSON.parse(fs.readFileSync(lock, 'utf8'));
  if (record.bricks.commit !== pin || record.files['vendor/pdfjs.js'] !== pdfHash)
    throw Error('Unexpected source version');
  for (const [file, hash] of Object.entries(record.files)) {
    if (digest(fs.readFileSync(file)) !== hash) throw Error('Unexpected content in ' + file);
  }
  console.log('Verified ' + Object.keys(record.files).length + ' local UI resources and licenses');
  process.exit(0);
}

const require = createRequire(import.meta.url);
const pdf = path.resolve(process.env.PDF4AGENT || '../Pdf4Agent');
const bricks = path.resolve(process.env.BRICKS4AGENT || '../Bricks4Agent');
const ui = path.join(bricks, 'packages/javascript/browser/ui_components');
const esbuild = require(require.resolve('esbuild', { paths: [root, pdf] }));
if (esbuild.version !== '0.28.2') throw Error('Require esbuild 0.28.2');
const git = (...args) => execFileSync('git', ['-C', bricks, ...args], {encoding:'utf8'}).trim();
if (git('rev-parse','HEAD') !== pin || git('status','--porcelain','--','packages/javascript/browser/ui_components','LICENSE','licenses/Apache-2.0.txt'))
  throw Error('Require clean Bricks4Agent UI at ' + pin);

const components = ['BasicButton','TextInput','TextArea','Dropdown','FileInput','FeatureCard','NativeDialog','Progress','Icon'];
const files = {};
function output(file, data) {
  files[file] = digest(data);
  if (fs.existsSync(file) && digest(fs.readFileSync(file)) === files[file]) return;
  fs.mkdirSync(path.dirname(file), {recursive:true});
  fs.writeFileSync(file, data);
}
const portable = fs.readFileSync(path.join(pdf, 'portable/pdfjs.js'));
if (digest(portable) !== pdfHash) throw Error('Unexpected PDF.js portable asset');
output('vendor/pdfjs.js', portable);
for (const name of ['pdfjs.txt','core-js-3.47.0-MIT.txt','esbuild-MIT.txt']) {
  output('licenses/' + name, fs.readFileSync(path.join(pdf,'vendor/licenses',name)));
}
for (const folder of ['cmaps','iccs','standard_fonts','wasm']) {
  const dir = path.join(pdf,'vendor/pdfjs',folder);
  for (const name of fs.readdirSync(dir).filter(name => name.startsWith('LICENSE')).sort()) {
    output('licenses/' + folder + '-' + name + '.txt', fs.readFileSync(path.join(dir,name)));
  }
}
output('licenses/Apache-2.0.txt', fs.readFileSync(path.join(bricks,'licenses','Apache-2.0.txt')));
output('licenses/Bricks4Agent-MIT.txt', fs.readFileSync(path.join(bricks,'LICENSE')));
output('licenses/Pdf4Agent-MIT.txt', fs.readFileSync(path.join(pdf,'LICENSE')));
for (const [name, src] of Object.entries({
  'palette':'palette.css', 'theme':'theme.css',
  'buttons':'common/BasicButton/BasicButton.theme.css',
  'cards':'common/FeatureCard/FeatureCard.theme.css'
})) output('vendor/' + name + '.css', fs.readFileSync(path.join(ui,src)));

const names = components.join(',');
const compiled = await esbuild.build({
  absWorkingDir:ui, bundle:true, platform:'browser', format:'iife', target:'es2022',
  treeShaking:true, logLevel:'error', charset:'utf8', write:false, minify:true, keepNames:true,
  legalComments:'inline', metafile:true, define:{'import.meta.url':'document.baseURI'},
  stdin:{sourcefile:'public.mjs',resolveDir:ui, contents:'import {' + names + '} from "./index.js";globalThis.KnowledgeBricks=Object.freeze({' + names + '});'},
  banner:{js:'/*! Bricks4Agent ' + pin + ' via public ui_components/index.js. See THIRD_PARTY_NOTICES.md */'},
  plugins:[{
    name:'public-ui',
    setup(build) {
      build.onResolve({filter:/^\.\.?\//}, args => {
        const target = path.resolve(args.resolveDir, args.path.split('?')[0]);
        if (!target.startsWith(ui + path.sep)) throw Error('Unexpected import ' + args.path);
        return {path:target, sideEffects:target===path.join(ui,'index.js') || target.endsWith('locale.js')};
      });
    }
  }]
});
const sources = Object.keys(Object.values(compiled.metafile.outputs)[0].inputs)
  .filter(s => s !== 'public.mjs').sort();
if (sources.some(s => s.startsWith('vendor/'))) throw Error('Unused vendor source included');
for (const component of components) {
  if (!sources.some(src => src.endsWith('/' + component + '.js'))) throw Error('Missing ' + component);
}
output('vendor/bricks.js',compiled.outputFiles[0].contents);
const record = {
  bricks:{repository:'https://github.com/forself/Bricks4Agent',commit:pin,components,sources},
  pdfjs:{version:'5.4.624',origin:'https://github.com/forself/Pdf4Agent',source:'portable/pdfjs.js'},
  esbuild:esbuild.version,files
};
fs.writeFileSync(lock, JSON.stringify(record,null,2) + '\n');
console.log('Built ' + components.length + ' Bricks4Agent components with ' + Object.keys(files).length + ' files.');

