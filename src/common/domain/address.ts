export enum AddressType {
  Internal = 'Internal',
  Metamask = 'Metamask',
  Custom = 'Custom',
}

export enum AddressFormat {
  Full = 'Full',
  Short = 'Short', // 0x12...cdef
  Auto = 'Auto', // todo
}

export enum AddressRole {
  Send = 'Send',
  Receive = 'Receive',
}

// Keep the legacy shape check separate from chain-specific address validation.
export const isLegacyUtxoAddress = (value: unknown) =>
  typeof value === 'string' && /^[A-Za-z0-9]{26,35}$/.test(value)
