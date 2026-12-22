/** Action enregistrée dans le journal des contacts du service client */
export enum ContactLogAction {
  CONTACTED = 'CONTACTED', // client contacté (coché)
  UNCHECKED = 'UNCHECKED', // contact décoché
  NOTE = 'NOTE', // note modifiée sans changer l'état
}
