// Snapvere by Brendigo
// Shared bounded compatibility and adversarial pattern probe.
export const picomatchProbe = [
    "const assert = require('node:assert/strict');",
    "const pm = require('picomatch');",
    "assert.equal(pm.isMatch('gallery/shot.png', '**/*.png'), true);",
    "assert.equal(pm.isMatch('gallery/shot.jpg', '**/*.png'), false);",
    "assert.equal(pm.isMatch('src/main.tsx', 'src/*.tsx'), true);",
    "const cases = [",
    "  ['+(*a)', 'a'.repeat(80) + '!'],",
    "  ['*(*a)', 'a'.repeat(80) + '!'],",
    "  ['+(a*)', 'a'.repeat(80) + '/'],",
    "  ['+(*)b', 'a'.repeat(80) + '!'],",
    "  ['+(*a)c', 'a'.repeat(80) + '!'],",
    "  ['+(a*b)', 'ab'.repeat(40) + '!'],",
    "];",
    "for (const [glob, input] of cases) assert.equal(pm.isMatch(input, glob), false, glob);"
].join("\n");
