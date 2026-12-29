const database = db.getSiblingDB(process.env.MONGO_DB);
database.createUser({
  user: 'saigontrade_reader',
  pwd: process.env.MONGO_READ_PASSWORD,
  roles: [{ role: 'read', db: database.getName() }]
});
database.createUser({
  user: 'saigontrade_importer',
  pwd: process.env.MONGO_IMPORT_PASSWORD,
  roles: [{ role: 'readWrite', db: database.getName() }]
});
