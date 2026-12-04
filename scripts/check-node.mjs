const [major, minor] = process.versions.node.split('.').map(Number);

if (major < 22 || (major === 22 && minor < 13)) {
  console.error(`This needs Node 22.13 or newer for built-in SQLite. You have ${process.versions.node}.`);
  process.exit(1);
}

try {
  await import('node:sqlite');
} catch {
  console.error('This Node version cannot load node:sqlite without a flag. Please use Node 22.13+ (or 23.4+).');
  process.exit(1);
}
