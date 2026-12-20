import mongoose from 'mongoose';
import type { ReadinessCheckStatus } from '@applymate/shared-types';

export async function connectDatabase(mongoUri: string): Promise<typeof mongoose> {
  mongoose.set('strictQuery', true);
  return mongoose.connect(mongoUri, {
    autoIndex: true,
    serverSelectionTimeoutMS: 5000,
  });
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

export function getDatabaseReadiness(configured: boolean): ReadinessCheckStatus {
  if (!configured) {
    return 'not_configured';
  }
  return mongoose.connection.readyState === 1 ? 'ok' : 'error';
}
