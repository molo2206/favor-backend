export enum OpportunityStage {
    PROSPECTING = 'PROSPECTING',
    QUALIFICATION = 'QUALIFICATION',
    PROPOSAL = 'PROPOSAL',
    NEGOTIATION = 'NEGOTIATION',
    WON = 'WON',
    LOST = 'LOST',
    // ✅ Nouveaux statuts
    TO_FOLLOW_UP = 'TO_FOLLOW_UP',   // à relancer
    NOT_INTERESTED = 'NOT_INTERESTED', // pas intéressé
}