const configuredLocalServices = process.env.USE_LOCAL_SERVICES?.toLowerCase();

if (configuredLocalServices && configuredLocalServices !== 'true' && configuredLocalServices !== 'false') {
  throw new Error('USE_LOCAL_SERVICES must be true or false.');
}

export const USE_LOCAL_SERVICES = configuredLocalServices === undefined
  ? process.env.NODE_ENV !== 'production'
  : configuredLocalServices === 'true';
