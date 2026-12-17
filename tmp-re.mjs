const re = /\braise\s+[\w.]+\s*,\s*\S/;
console.log("single:", re.test("raise RuntimeError, 'x'"));
console.log("indented:", re.test("    raise RuntimeError, 'x'"));
console.log("match:", "    raise RuntimeError, 'x'".match(re));
