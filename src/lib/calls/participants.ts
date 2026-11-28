export type CallParticipantReference = {
  identity: string;
  attributes?: Readonly<Record<string, string>>;
};

export function createCallParticipantIdentity(connectionId: string) {
  return `samepage-${connectionId}`;
}

export function participantMatchesUser(participant: CallParticipantReference, userId: string) {
  return participant.attributes?.samepageUserId === userId || participant.identity === userId;
}
