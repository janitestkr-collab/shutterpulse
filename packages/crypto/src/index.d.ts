export type HexString = `0x${string}`;

export interface G1PointLike {
  toBytes(isCompressed?: boolean): Uint8Array;
  toHex?(isCompressed?: boolean): string;
  multiply(scalar: bigint): G1PointLike;
  assertValidity(): void;
}

export interface ShutterEncryptionVectorData {
  message: HexString;
  eon_public_key: HexString;
  epoch_id: HexString;
  sigma: HexString;
  expected: HexString;
}

export interface ShutterDecryptionVectorData {
  cipher: HexString;
  epoch_secret_key: HexString;
  expected: HexString;
}

export type ShutterTestVector =
  | {
      id: string;
      name: string;
      description: string;
      type: 'encryption';
      test_data: ShutterEncryptionVectorData;
    }
  | {
      id: string;
      name: string;
      description: string;
      type: 'decryption';
      test_data: ShutterDecryptionVectorData;
    };

export interface VectorVerificationResult {
  id: string;
  name: string;
  type: 'encryption' | 'decryption';
  description: string;
  pass: boolean;
  expected: string;
  actual: string | null;
  durationMs: number;
  error?: string;
}

export declare function hexToBytes(hex: string): Uint8Array;
export declare function bytesToHex(bytes: Uint8Array): HexString;
export declare function utf8ToHex(text: string): HexString;
export declare function hexToUtf8(hex: string): string;
export declare function generateRandomHex32(): HexString;
export declare function computeIdentityP1(identityPreimageHex: string): G1PointLike;
export declare function encryptData(
  msgHex: string,
  identityPreimageHex: string,
  eonKeyHex: string,
  sigmaHex?: string,
): HexString;
export declare function decryptData(
  encryptedMessageHex: string,
  epochSecretKeyHex: string,
): HexString;
export declare function verifyShutterVector(vector: ShutterTestVector): VectorVerificationResult;
