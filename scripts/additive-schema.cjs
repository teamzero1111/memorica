// Split Prisma-generated SQL without splitting semicolons inside quoted values.
function statements(sql) {
  const source = sql.replace(/^\s*--[^\n]*$/gm, "");
  const result = [];
  let buffer = "", quote = "";
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (quote) {
      buffer += char;
      if (char === quote) {
        if (source[i + 1] === quote) buffer += source[++i];
        else quote = "";
      }
    } else if (char === "'" || char === '"') {
      quote = char; buffer += char;
    } else if (char === ";") {
      if (buffer.trim()) result.push(buffer.trim());
      buffer = "";
    } else buffer += char;
  }
  if (quote || buffer.trim()) throw new Error("Unexpected SQL format.");
  return result;
}

function additiveRepairSql(difference, initialMigration) {
  const normalize = sql => sql.replace(/\s+/g, " ").trim();
  try {
    const allowed = new Set(statements(initialMigration).filter(sql =>
      /^CREATE TABLE "/.test(sql) || /^CREATE (?:UNIQUE )?INDEX "/.test(sql) ||
      /^ALTER TABLE "\w+" ADD CONSTRAINT "\w+" FOREIGN KEY /.test(sql)
    ).map(normalize));
    const changes = statements(difference);
    if (!changes.length || changes.some(sql => !allowed.has(normalize(sql)))) return null;
    // Every change must exactly match an additive statement in the committed
    // initial migration. No column edits, drops, updates or deletes are allowed.
    return `BEGIN;\n${changes.map(sql => sql + ";").join("\n\n")}\nCOMMIT;\n`;
  } catch { return null; }
}

module.exports = { additiveRepairSql };
