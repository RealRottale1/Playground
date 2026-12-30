// Run: node tests/engine.test.js   (no dependencies; loads the browser script into a VM)
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const box = {};
vm.createContext(box);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/engine.js'), 'utf8')
  + '\nglobalThis.X = { evaluateAll, decimalLatex, fractionLatex };', box);
const { evaluateAll, decimalLatex, fractionLatex } = box.X;

const show = (r) => (r === null || r === 'Error' ? r : decimalLatex(r));
const pad = (...lines) => Array.from(evaluateAll(lines), show);
const one = (src) => pad(src)[0];
const frac = (src) => fractionLatex(evaluateAll([src])[0]);
const is = (src, want) => assert.strictEqual(one(src), want, src);

const tests = {
  'arithmetic and order of operations'() {
    is('5+3', '8'); is('2+3\\cdot4', '14'); is('-2^2', '-4'); is('2^{-1}', '0.5'); is('2^34', '32');
    is('10-3-2', '5'); is('2\\cdot-3', '-6'); is('0.1+0.2', '0.3'); is('.5+1.', '1.5'); is('8/2/2', '2');
    is('2\\left(3+1\\right)', '8'); is('\\left(1+1\\right)\\left(2+1\\right)', '6'); is('\\left|2-5\\right|', '3');
    is('', null);
  },
  'the standardDeviation example'() {
    assert.deepStrictEqual(pad('standardDeviation=\\frac{25}{\\sqrt{4}}', 'standardError=\\frac{standardDeviation}{\\sqrt{n}}', 'n=25'),
      ['12.5', '2.5', '25']);
    assert.deepStrictEqual(pad('standardDeviation=\\frac{25}{\\sqrt{4}}', '\\frac{standarddeviation}{2}'), ['12.5', 'Error']);
  },
  'names'() {
    assert.deepStrictEqual(pad('ab=6', 'a=2', 'b=5', 'ab', 'a\\cdot b', '2ab', 'a2=9', 'a2+1'), ['6', '2', '5', '6', '10', '12', '9', '10']);
    for (const bad of ['2a=5', 'a_1=5', 'a+b=5', 'x=5', 'dx=5', 'e=5', 'pi=5', '\\pi=5', 'sqrt=5', 'int=5', 'sin=5', '=5', 'a=', 'a==5']) is(bad, 'Error');
    is('n'.repeat(64) + '=1', '1'); is('n'.repeat(65) + '=1', 'Error');
    assert.deepStrictEqual(pad('pinCount=3', 'interest=4', 'constructor', 'toString=1'), ['3', '4', 'Error', '1']);
  },
  'reassigning, loops and undefined'() {
    assert.deepStrictEqual(pad('a=1', 'a=2', 'a'), ['1', 'Error', '1']);
    assert.deepStrictEqual(pad('a=b', 'b=a', 'c=c+1', 'q', 'd=q+1'), Array(5).fill('Error'));
  },
  'Error cases'() {
    for (const bad of ['\\frac{1}{0}', '2+', '\\sqrt{ }', '\\sqrt{-4}', '\\left(2', '0^{-1}', '\\ln', 'ln\\left(0\\right)', '[1,2]', '5\\%',
      'tan\\left(\\frac{\\pi}{2}\\right)', '10^{400}', 'x+1', 'arcsin\\left(2\\right)', '2=2']) is(bad, 'Error');
  },
  'functions'() {
    is('sin\\left(\\pi\\right)', '0'); is('cos\\left(\\pi\\right)', '-1'); is('sin\\left(\\frac{\\pi}{6}\\right)', '0.5');
    is('sin^2\\left(1\\right)+cos^2\\left(1\\right)', '1'); is('sin^{-1}\\left(1\\right)', '1.5707963268');
    is('ln\\left(e^2\\right)', '2'); is('log\\left(1000\\right)', '3'); is('log_3\\left(243\\right)', '5'); is('abs\\left(-3\\right)', '3');
    is('\\sqrt[3]{-8}', '-2'); is('\\left(-8\\right)^{\\frac{1}{3}}', '-2'); is('\\sqrt{2}^2-2', '0'); is('2\\pi r', 'Error'); is('sqrt(16)', '4');
  },
  'fractions only when exact'() {
    assert.strictEqual(frac('\\frac{25}{\\sqrt{4}}'), '\\frac{25}{2}'); assert.strictEqual(frac('-0.75'), '-\\frac{3}{4}');
    assert.strictEqual(frac('\\sqrt{\\frac{1}{9}}'), '\\frac{1}{3}'); assert.strictEqual(frac('\\frac{1}{3}+\\frac{1}{6}'), '\\frac{1}{2}');
    assert.strictEqual(frac('\\int_0^1x^2dx'), '\\frac{1}{3}');
    for (const none of ['\\sqrt{2}', '\\pi', '4', 'e', '\\frac{\\pi}{4}', 'sin\\left(\\pi\\right)']) assert.strictEqual(frac(none), null, none);
  },
  'large and small numbers'() {
    is('2^{60}', '1.1529215046\\times10^{18}'); is('\\frac{1}{10^9}', '1\\times10^{-9}'); is('123456789012.1', '123456789012.1');
    is('\\left(2^{900}\\right)^{900}', 'Error'); is('1.0000001^{1000}', '1.000100005');
  },
  'integrals'() {
    is('\\int_0^1xdx', '0.5'); is('\\int_0^3x^2dx+1', '10'); is('\\int_0^23xdx', '6'); is('\\int_0^5dx', '5'); is('\\int_1^0xdx', '-0.5');
    is('\\int_0^1x^{22}dx', '0.0434782609'); is('\\int_0^{\\pi}sin\\left(x\\right)dx', '2'); is('\\int_{-1}^1x^3dx', '0');
    is('\\int_1^e\\frac{1}{x}dx', '1'); is('\\int_{-1}^1\\left|x\\right|dx', '1'); is('\\int_{-100}^{100}e^{-x^2}dx', '1.7724538509');
    is('\\int_0^1\\frac{1}{\\sqrt{x}}dx', '2'); is('\\int_0^1ln\\left(x\\right)dx', '-1');
    is('\\int_{-1}^1\\frac{1}{\\sqrt{1-x^2}}dx', '3.1415926536');
    is('\\int_{-1}^1\\frac{sin\\left(x\\right)}{x}dx', '1.8921661407');
    is('\\int_0^1\\int_0^{x}xdxdx', '0.1666666667');
    assert.deepStrictEqual(pad('a=4', 'area=\\int_0^aa\\cdot xdx', 'area+1'), ['4', '32', '33']);
    for (const bad of ['\\int_0^1x', '\\int_0^{ }xdx', '\\int_{ }^1xdx', '\\int_0^1xdy', '\\int_0^1ydy', '\\int_0^1\\frac{1}{x}dx', '\\int_{-1}^1\\frac{1}{x}dx',
      '\\int_{-1}^2\\frac{1}{x}dx', '\\int_{-1}^1\\frac{1}{x^2}dx', '\\int_0^xxdx', '\\int_0^1xdx+x']) is(bad, 'Error');
  },
  'heavy integrals stay quick'() {
    const t = Date.now();
    pad('\\int_0^1\\int_0^1\\int_0^1sin\\left(50x\\right)dxdxdx', '\\int_0^{1000}sin\\left(x^2\\right)dx');
    assert(Date.now() - t < 2000, `took ${Date.now() - t} ms`);
  },
};
let bad = 0;
for (const [name, run] of Object.entries(tests)) {
  try { run(); console.log('ok   ' + name); } catch (e) { bad++; console.log('FAIL ' + name + '\n     ' + e.message.split('\n').slice(0, 12).join('\n     ')); }
}
process.exit(bad ? 1 : 0);
