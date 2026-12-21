async function load(table: string, order = "created_at", ascending = true) {
  const r = await dbSelect(table, { order, ascending });
  if (r.error) {
    const tableMissing = /does not exist|schema cache/i.test(r.error.message);
    if (tableMissing && !CORE_REQUIRED_TABLES.has(table)) console.info(`[${table}] optional table unavailable: ${r.error.message}`);
    else console.error(`[${table}] failed to load: ${r.error.message}`);
    return null;
  }
  return r.data || [];
}