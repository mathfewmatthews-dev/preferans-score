export type SeatId = "north" | "east" | "south" | "west" | "south-west" | "north-west";
export const SEAT_MODEL_VERSION = 1 as const;

export interface SeatDefinition {
  id: SeatId;
  label: string;
  playerIndex: number;
  nameLocked: boolean;
}

export interface GameParticipant {
  id: string;
  name: string;
  avatarUrl?: string | null;
  userId?: string | null;
  joinedAt: number;
}

export interface SeatAssignment {
  seatId: SeatId;
  participantId: string | null;
}

export const seatDefinitions = (count: number): Array<Omit<SeatDefinition, "nameLocked">> => {
  if (count === 3) return [
    { id: "east", label: "Восток", playerIndex: 0 },
    { id: "south", label: "Юг", playerIndex: 1 },
    { id: "west", label: "Запад", playerIndex: 2 },
  ];
  if (count === 4) return [
    { id: "north", label: "Север", playerIndex: 0 },
    { id: "east", label: "Восток", playerIndex: 1 },
    { id: "south", label: "Юг", playerIndex: 2 },
    { id: "west", label: "Запад", playerIndex: 3 },
  ];
  return [
    { id: "north", label: "Север", playerIndex: 0 },
    { id: "east", label: "Восток", playerIndex: 1 },
    { id: "south", label: "Юг", playerIndex: 2 },
    { id: "south-west", label: "Юго-запад", playerIndex: 3 },
    { id: "north-west", label: "Северо-запад", playerIndex: 4 },
  ];
};

export function defaultPlayerNames(count: number): string[] {
  return seatDefinitions(count).map((seat) => seat.label);
}

export function normalizeSeatState(source: {
  players: string[];
  seats?: SeatDefinition[];
  participants?: GameParticipant[];
  seatAssignments?: SeatAssignment[];
}): Pick<typeof source, "seats" | "participants" | "seatAssignments"> {
  const definitions = seatDefinitions(source.players.length);
  const seats = definitions.map((definition) => {
    const existing = source.seats?.find((seat) => seat.id === definition.id);
    const name = String(source.players[definition.playerIndex] || "").trim();
    const legacyDefault = /^Игрок\s+\d+$/i.test(name);
    return {
      ...definition,
      nameLocked: existing?.nameLocked ?? Boolean(name && name !== definition.label && !legacyDefault),
    };
  });
  const participants = Array.isArray(source.participants)
    ? source.participants.filter((item) => item && typeof item.id === "string").map((item) => ({
      id: item.id,
      name: String(item.name || "").trim(),
      avatarUrl: typeof item.avatarUrl === "string" ? item.avatarUrl : null,
      userId: typeof item.userId === "string" ? item.userId : null,
      joinedAt: Number(item.joinedAt || 0),
    }))
    : [];
  const participantIds = new Set(participants.map((item) => item.id));
  const used = new Set<string>();
  const seatAssignments = seats.map((seat) => {
    const existing = source.seatAssignments?.find((assignment) => assignment.seatId === seat.id);
    const participantId = existing?.participantId && participantIds.has(existing.participantId) && !used.has(existing.participantId)
      ? existing.participantId
      : null;
    if (participantId) used.add(participantId);
    return { seatId: seat.id, participantId };
  });
  return { seats, participants, seatAssignments };
}

export function participantSeat(assignments: SeatAssignment[], participantId: string | null | undefined): SeatAssignment | null {
  if (!participantId) return null;
  return assignments.find((assignment) => assignment.participantId === participantId) || null;
}

export function canParticipantChangeSeat(scoringRecordCount: number, isCreator: boolean, completed: boolean): boolean {
  return !completed && (isCreator || scoringRecordCount === 0);
}
