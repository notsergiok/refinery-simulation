import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { processes, materials } from './catalog.mjs';
import { auditNetwork, renderRouteReport, traceReachability } from './audit.mjs';
import { symbolicReachability, renderSymbolicReport } from './symbolic.mjs';
import { solveFlowsheet, planningState } from './flowsheet.mjs';
import { benchmarkCases } from './benchmarks.mjs';
import { numericCoverage } from './validation.mjs';
import { recommendNext, recommendAfter } from './planning.mjs';
import { operationExample } from './operations.mjs';
import { exampleSite } from './examples.mjs';
import { renderResults } from './report.mjs';
import { DEFAULT_IMPORTS, ALTERNATIVE_IMPORTS } from './boundaries.mjs';

const [command='help', arg, after] = process.argv.slice(2);
const jsonFile = async name=>JSON.parse(await readFile(name,'utf8'));
const print = data=>console.log(JSON.stringify(data,null,2));
async function run() {
  switch(command) {
    case 'example': return print(exampleSite({assay:arg??'urals'}));
    case 'simulate': return print(solveFlowsheet(arg?await jsonFile(arg):exampleSite()));
    case 'campaign': return print(operationExample());
    case 'catalog': {
      if (!arg) return print({processes,materials});
      if (!Object.hasOwn(processes,arg)) throw new Error('Неизвестный вариант ' + arg);
      return print(processes[arg]);
    }
    case 'recommend': {
      const input=arg?await jsonFile(arg):exampleSite();
      const state=input.lines || input.feeds ? planningState(input,solveFlowsheet(input)) : input;
      return print(after?recommendAfter(state,after):recommendNext(state));
    }
    case 'routes': {
      const imports=arg?await jsonFile(arg):DEFAULT_IMPORTS;
      const {routes, totalPairs, matchedPairs, byMaterial, reachability, terminalMaterials, unsourcedInputs} =
        auditNetwork(processes,materials,imports);
      return print({routes,totalPairs,matchedPairs,byMaterial,reachability,terminalMaterials,unsourcedInputs});
    }
    case 'reach': {
      const {imports=DEFAULT_IMPORTS,installed=Object.keys(processes)}=arg?await jsonFile(arg):{};
      return print(traceReachability(processes,imports,installed));
    }
    case 'benchmarks': return print(benchmarkCases());
    case 'check': return print(numericCoverage());
    case 'report': {
      const directory=new URL('./reports/',import.meta.url);
      const basic=auditNetwork(processes,materials,DEFAULT_IMPORTS);
      const expanded=auditNetwork(processes,materials,ALTERNATIVE_IMPORTS);
      const stats=numericCoverage();
      const outputs={
        'routes.md': renderRouteReport(basic,expanded),
        'configurations.md': renderSymbolicReport(processes,materials,...[DEFAULT_IMPORTS,ALTERNATIVE_IMPORTS]
          .map(imports=>symbolicReachability(processes,materials,imports))),
        'experiments.md': renderResults(stats),
      };
      await mkdir(directory,{recursive:true});
      for(const [name,content] of Object.entries(outputs)) await writeFile(new URL(name,directory),content);
      return print({reports:Object.keys(outputs),...stats});
    }
    case 'help': return console.log('node model/cli.mjs example [urals|light|heavy] | simulate [scheme.json] | campaign | catalog [card:2.04] | recommend [scheme-or-state.json] [built-id] | routes [imports.json] | reach [configuration.json] | check | benchmarks | report');
    default: throw new Error('Неизвестная команда ' + command);
  }
}
try { await run(); }
catch (error) { console.error(error.message);process.exitCode=1; }
