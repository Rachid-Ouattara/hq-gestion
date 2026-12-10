import { uploadFile } from './api.js';

/** Associe une liste de fichiers (déjà choisis dans un formulaire de
 * création) à une entité qui vient d'être créée — appelé juste après le
 * `post()` principal, une fois l'id connu. */
export async function uploadAttachments(files, { module_code, entity_type, entity_id }) {
  for (const fichier of files) {
    const fd = new FormData();
    fd.append('fichier', fichier);
    fd.append('module_code', module_code);
    fd.append('entity_type', entity_type);
    fd.append('entity_id', entity_id);
    await uploadFile('/attachments', fd);
  }
}
