// Snapvere by Brendigo
// Candidate-only evidence. Never modify the tracked dependency graph or
// weaken the installed fork's mandatory regression and audit checks.
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { picomatchProbe } from "../apps/desktop/tests/picomatchProbe.mjs";

const version = "4.0.7";
const work = mkdtempSync(join(tmpdir(), "snapvere-upstream-"));
const report = {name:"picomatch", version, qualified:false, scope:"isolated official upstream candidate; not shipped"};
try {
  writeFileSync(join(work,"package.json"), JSON.stringify({name:"snapvere-candidate",private:true,dependencies:{picomatch:version}}));
  const install = spawnSync("npm", ["install","--ignore-scripts","--no-audit","--no-fund","--registry=https://registry.npmjs.org/"], {cwd:work,encoding:"utf8",timeout:90000});
  if (install.error || install.status!==0) throw new Error("Candidate install unavailable");
  const lock=JSON.parse(readFileSync(join(work,"package-lock.json"),"utf8"));
  const dep=lock.packages["node_modules/picomatch"];
  const pkg=JSON.parse(readFileSync(join(work,"node_modules/picomatch/package.json"),"utf8"));
  if (pkg.name!=="picomatch"||pkg.version!==version||dep.version!==version||
      dep.resolved!=="https://registry.npmjs.org/picomatch/-/picomatch-"+version+".tgz"||
      !/^sha512-[A-Za-z0-9+/]+={0,2}$/.test(dep.integrity)) throw new Error("Unexpected candidate provenance");
  report.integrity=dep.integrity;report.license=pkg.license;
  const probe=spawnSync(process.execPath,["-e",picomatchProbe],{cwd:work,encoding:"utf8",timeout:4000});
  report.regression=probe.error?.code==="ETIMEDOUT"?"timeout":probe.status===0?"pass":"fail";
  const audit=spawnSync("npm",["audit","--audit-level=high","--json"],{cwd:work,encoding:"utf8",timeout:60000});
  if(audit.error) report.audit="unavailable";
  else {
    try {const result=JSON.parse(audit.stdout);report.audit=result.error||!result.metadata?.vulnerabilities?"unavailable":audit.status===0?"pass":"fail";}
    catch {report.audit="unavailable";}
  }
  report.qualified=report.regression==="pass"&&report.audit==="pass";
} catch(error) {
  report.error=error.message;
} finally {
  rmSync(work,{recursive:true,force:true});
}
mkdirSync("dependency-reports",{recursive:true});
writeFileSync("dependency-reports/picomatch-upstream.json",JSON.stringify(report,null,2)+"\n");
console.log(JSON.stringify(report));
// A failed candidate is not a shipped dependency finding; leave the
// existing mandatory npm audit and shipped-package security tests intact.
