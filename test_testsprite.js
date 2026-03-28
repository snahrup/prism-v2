// Try to invoke TestSprite and discover tools
const { execSync } = require('child_process');

// List potential tool names
const potentialTools = [
  'list_tools',
  'get_tools',
  'run_tests',
  'generate_tests',
  'test_file',
  'analyze_code',
  'create_test_suite',
  'validate_tests',
  'get_status',
  'help',
  'describe',
];

console.log('TestSprite is configured in .mcp.json');
console.log('Package: @testsprite/testsprite-mcp');
console.log('\nPotential tool names to try:');
potentialTools.forEach(tool => {
  console.log(`  - mcp__TestSprite__${tool}`);
});
