const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const Module = require('node:module');
const esbuild = require('esbuild');

// Run with: node --test src/renderer/features/task-flow/flowGraph.test.cjs
function load(source) {
  const filename = path.join(__dirname, source);
  const { outputFiles } = esbuild.buildSync({ entryPoints: [filename], bundle: true,
    write: false, platform: 'node', format: 'cjs' });
  const compiled = new Module(filename, module);
  compiled._compile(outputFiles[0].text, filename);
  return compiled.exports;
}
const { buildFlowGraph } = load('flowGraph.ts');
const { layoutFlowChain } = load('flowLayout.ts');
const task = (id, predecessorId = null, extra = {}) => ({ id, title: id, predecessorId,
  status: 'todo', workflowStage: 'todo', sortOrder: 0, createdAt: '2026-12-07', ...extra });
function flatten(graph) {
  const result = [], pending = graph.chains.map(chain => chain.root);
  while (pending.length) { const node = pending.pop(); result.push(node); pending.push(...node.children); }
  return result;
}

test('cuts cycle edges independently of input order and retains all descendants', () => {
  const input = [task('a', 'b'), task('b', 'a'), task('c', 'a'), task('d', 'c')];
  for (const items of [input, [...input].reverse(), [input[2], input[0], input[3], input[1]]]) {
    const graph = buildFlowGraph(items);
    assert.deepEqual([...graph.cycleNodeIds].sort(), ['a', 'b']);
    assert.equal(graph.chains.length, 1);
    assert.ok(graph.chains.every(chain => chain.hasCycle));
    assert.deepEqual(flatten(graph).map(node => node.task.id).sort(), ['a', 'b', 'c', 'd']);
  }
});

test('handles missing and self predecessors as explicit placeholders', () => {
  const graph = buildFlowGraph([task('self', 'self'), task('orphan', 'missing')]);
  assert.equal(graph.cycleNodeIds.size, 1);
  for (const chain of graph.chains) {
    assert.ok(chain.root.orphanPredecessorId || graph.cycleNodeIds.has(chain.rootId));
    assert.ok(chain.root.blocked);
  }
  assert.deepEqual(buildFlowGraph([]).chains, []);
});

test('derives status precedence, readiness, cancellation and subtask counts without mutating tasks', () => {
  const input = [task('done', null, { status: 'done', workflowStage: 'review' }), task('ready', 'done'),
    task('canceled', null, { status: 'canceled', workflowStage: 'doing' }), task('blocked', 'canceled'),
    task('doing', null, { workflowStage: 'doing', subtasks: [{ isDone: true }, { isDone: false }] }),
    task('review', null, { workflowStage: 'review' }), task('waiting', 'doing')];
  const before = JSON.stringify(input);
  const nodes = new Map(flatten(buildFlowGraph(input)).map(node => [node.task.id, node]));
  assert.equal(nodes.get('done').state, 'done');
  assert.equal(nodes.get('canceled').state, 'canceled');
  assert.equal(nodes.get('doing').state, 'doing');
  assert.equal(nodes.get('review').state, 'review');
  assert.ok(nodes.get('ready').ready);
  assert.equal(nodes.get('blocked').blockedReason, 'predecessor-canceled');
  assert.equal(nodes.get('waiting').blockedReason, 'predecessor-open');
  assert.equal(nodes.get('doing').subtaskDone, 1);
  assert.equal(nodes.get('doing').subtaskTotal, 2);
  assert.equal(JSON.stringify(input), before);
});

test('orders roots and siblings by sortOrder and createdAt, independently of titles', () => {
  const graph = buildFlowGraph([task('root-late', null, { sortOrder: 2 }), task('root-first'),
    task('a', 'root-first', { createdAt: '2026-12-06' }), task('z', 'root-first', { createdAt: '2026-12-05' }),
    task('earliest', 'root-first', { sortOrder: -1 })]);
  assert.equal(graph.chains[0].rootId, 'root-first');
  assert.deepEqual(graph.chains[0].root.children.map(node => node.task.id), ['earliest', 'z', 'a']);
  assert.equal(graph.chains[0].branchCount, 1);
  assert.equal(graph.chains[0].blockedCount, 3);
});

test('keeps unequal-height linear nodes top aligned and separates expanded branches', () => {
  const chain = buildFlowGraph([task('a'), task('b', 'a'), task('c', 'a'), task('d', 'b')]).chains[0];
  const layout = layoutFlowChain(chain, new Map([['b', 260]]), false, 248, 1000);
  const positions = new Map(layout.positions.map(position => [position.node.task.id, position]));
  assert.equal(positions.get('b').x, 308);
  assert.equal(positions.get('d').y, positions.get('b').y);
  assert.ok(positions.get('c').y >= positions.get('b').y + positions.get('b').height + 20);
  assert.ok(layout.height >= 408);
  assert.equal(layout.edges.length, 3);
});

test('supports 1000-node chains without recursive graph construction or shrinking fallback cards', () => {
  const graph = buildFlowGraph(Array.from({ length: 1000 }, (_, index) => task(String(index), index ? String(index - 1) : null)));
  assert.equal(graph.chains[0].stepCount, 1000);
  assert.equal(graph.chains[0].maxDepth, 999);
  const layout = layoutFlowChain(graph.chains[0], new Map(), true, 180, 188);
  assert.equal(layout.positions.length, 1000);
  assert.ok(layout.positions.every(position => position.width === 180));
  assert.ok(layout.positions.every((position, index) => !index || position.y >= layout.positions[index - 1].y + 184));
});

const { exportFlowchart, flowchartFilename } = load('flowExport.ts');

test('exports every DAG branch and merge once, including escaped titles', () => {
  const chain = buildFlowGraph([task('a', null, {title:'开始 "quoted" [x] <b> & #'}),
    task('b','a'), task('c','a'), task('d',null,{predecessorIds:['b','c']})]).chains[0];
  const before = JSON.stringify(chain);
  const code = exportFlowchart(chain);
  assert.ok(code.startsWith('flowchart LR\n'));
  assert.equal((code.match(/ --> /g) ?? []).length, 4);
  assert.equal((code.match(/\["/g) ?? []).length, 4);
  assert.ok(code.includes('#34;quoted#34; #91;x#93; #60;b#62; #38; #35;'));
  assert.equal(JSON.stringify(chain), before);
});

test('exports missing predecessors as shared placeholders and retains cycles', () => {
  const orphan = buildFlowGraph([task('a','missing'), task('b','a',{predecessorIds:['a','missing']})]).chains[0];
  const code = exportFlowchart(orphan);
  assert.equal((code.match(/范围外前置任务/g) ?? []).length, 1);
  assert.equal((code.match(/ --> /g) ?? []).length, 3);
  const cycle = buildFlowGraph([task('a','b'), task('b','a')]).chains[0];
  assert.equal((exportFlowchart(cycle).match(/ --> /g) ?? []).length, 2);
});

test('exports standalone subtask flows and safe filenames', () => {
  assert.equal(exportFlowchart(buildFlowGraph([task('a')]).chains[0]), 'flowchart LR\n  task1["a"]\n');
  assert.equal(flowchartFilename('a/b:*?"<>|'), 'a_b_______.mmd');
  assert.equal(flowchartFilename('... '), 'flowchart.mmd');
});
