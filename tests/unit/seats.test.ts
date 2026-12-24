import { describe, expect, it } from "vitest";
import { canParticipantChangeSeat, defaultPlayerNames, normalizeSeatState } from "../../src/domain/seats";

describe("seat model", () => {
  it("uses stable directional names for every supported player count", () => {
    expect(defaultPlayerNames(3)).toEqual(["Восток", "Юг", "Запад"]);
    expect(defaultPlayerNames(4)).toEqual(["Север", "Восток", "Юг", "Запад"]);
    expect(defaultPlayerNames(5)).toEqual(["Север", "Восток", "Юг", "Юго-запад", "Северо-запад"]);
  });

  it("preserves custom names and valid participant assignments", () => {
    const normalized = normalizeSeatState({
      players: ["Анна", "Юг", "Запад"],
      participants: [{ id: "guest-1", name: "", joinedAt: 1 }],
      seatAssignments: [{ seatId: "east", participantId: "guest-1" }],
    });
    expect(normalized.seats?.[0]?.nameLocked).toBe(true);
    expect(normalized.seatAssignments?.[0]?.participantId).toBe("guest-1");
  });

  it("lets everyone move before scoring and only the creator afterwards", () => {
    expect(canParticipantChangeSeat(0, false, false)).toBe(true);
    expect(canParticipantChangeSeat(1, false, false)).toBe(false);
    expect(canParticipantChangeSeat(1, true, false)).toBe(true);
    expect(canParticipantChangeSeat(0, true, true)).toBe(false);
  });
});
