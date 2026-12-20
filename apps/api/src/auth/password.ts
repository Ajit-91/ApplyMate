import bcrypt from 'bcryptjs';

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(password: string, hash: string): Promise<boolean>;
  verifyAgainstDummy(password: string): Promise<void>;
}

export class BcryptPasswordHasher implements PasswordHasher {
  private readonly cost: number;
  private dummyHashPromise: Promise<string> | null = null;

  constructor(cost: number) {
    this.cost = cost;
  }

  async hash(password: string): Promise<string> {
    return bcrypt.hash(password, this.cost);
  }

  async verify(password: string, hash: string): Promise<boolean> {
    return bcrypt.compare(password, hash);
  }

  async verifyAgainstDummy(password: string): Promise<void> {
    if (!this.dummyHashPromise) {
      this.dummyHashPromise = bcrypt.hash('applymate-dummy-timing-guard', this.cost);
    }
    const dummyHash = await this.dummyHashPromise;
    await bcrypt.compare(password, dummyHash);
  }
}
