/**
 * Transmet l'auteur (et un commentaire facultatif) au trigger de traçabilité
 * des équipements (migration 042), pour la transaction en cours uniquement
 * (`set_config(..., true)` = portée transactionnelle : rien ne fuit vers une
 * autre requête qui réutiliserait la même connexion du pool).
 */
export async function setTraceContext(client, { userId, commentaire = null }) {
  await client.query(
    `SELECT set_config('hq.user_id', $1, true), set_config('hq.commentaire', $2, true)`,
    [userId ? String(userId) : '', commentaire || '']
  );
}
