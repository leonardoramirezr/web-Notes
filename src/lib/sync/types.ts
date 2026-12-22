/**
 * The synced members of a Simplenote note. Dates are seconds since 1970. Notes may carry members that this app
 * does not know; they are always kept as they are.
 */
export interface NoteData {
  content: string;
  creationDate: number;
  modificationDate: number;
  /** Whether the note is in the trash. */
  deleted: boolean | 0 | 1;
  publishURL: string;
  shareURL: string;
  systemTags: string[];
  tags: string[];
  [member: string]: unknown;
}

/** The last version of a note that the server confirmed. Local changes are sent as differences from it. */
export interface Ghost {
  version: number;
  data: Record<string, unknown>;
}

/** One operation of a JSON diff, in the format Simperium uses. */
export interface DiffOperation {
  /** `+` add, `-` remove, `r` replace, `I` increment, `L` list diff, `O` object diff, `d` text delta. */
  o: '+' | '-' | 'r' | 'I' | 'L' | 'O' | 'd';
  v?: unknown;
}

export type ObjectDiff = Record<string, DiffOperation>;

/** A change sent to the server that waits for its confirmation. */
export interface OutgoingChange {
  o: 'M';
  id: string;
  /** Identifies the change, so sending it twice never applies it twice. */
  ccid: string;
  v: ObjectDiff;
  /** The version the change is based on; missing for new notes. */
  sv?: number;
  /** The whole note, sent only when the server could not apply `v`. */
  d?: NoteData;
}

/** A change received from the server. */
export interface IncomingChange {
  id: string;
  o?: 'M' | '-';
  v?: ObjectDiff;
  sv?: number;
  ev?: number;
  cv?: string;
  ccids?: string[];
  error?: number;
}

/** Everything the app keeps on this device. */
export interface LocalState {
  notes: Map<string, NoteData>;
  ghosts: Map<string, Ghost>;
  sent: Map<string, OutgoingChange>;
  /** Notes with changes that the server has not confirmed. */
  dirty: Set<string>;
  /** The last change version that was fully applied, or null when everything must be downloaded. */
  changeVersion: string | null;
}
