import { useEffect, useRef, useState } from 'react';
import { Download, Eye, EyeOff, Paperclip, Trash2 } from 'lucide-react';
import { del, get, tokens, uploadFile } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useToast } from '../lib/toast.jsx';

const PREVIEWABLE_INLINE = (mime) => mime?.startsWith('image/') || mime?.startsWith('video/');
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const isDocx = (pj) => pj.type_mime === DOCX_MIME || /\.docx$/i.test(pj.nom_original || '');
const READABLE_ON_DEMAND = (pj) => pj.type_mime === 'application/pdf' || isDocx(pj);

// Mise en forme minimale du document Word converti, affiché dans une iframe
// isolée (sandbox sans scripts) : le HTML vient du fichier, pas de l'ERP.
const DOCX_STYLES = `
  body { font-family: Georgia, 'Times New Roman', serif; color: #1e293b; line-height: 1.55;
         max-width: 780px; margin: 0 auto; padding: 32px 40px; background: #fff; }
  img { max-width: 100%; height: auto; }
  table { border-collapse: collapse; margin: 12px 0; }
  td, th { border: 1px solid #cbd5e1; padding: 4px 8px; vertical-align: top; }
  h1, h2, h3 { line-height: 1.25; }`;

/** Convertit un .docx en HTML dans le navigateur (mammoth chargé à la demande,
 * pour ne pas alourdir le reste de l'application). Les anciens .doc (format
 * binaire) ne sont pas convertibles : ils restent téléchargeables. */
function DocxPreview({ blob, nom }) {
  const [html, setHtml] = useState(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([import('mammoth/mammoth.browser.js'), blob.arrayBuffer()])
      .then(([mod, arrayBuffer]) => (mod.default || mod).convertToHtml({ arrayBuffer }))
      .then((result) => { if (!cancelled) setHtml(result.value); })
      .catch(() => { if (!cancelled) setError(true); });
    return () => { cancelled = true; };
  }, [blob]);

  if (error) return <p className="mb-2 text-xs text-red-500">Ce document Word n'a pas pu être affiché. Téléchargez-le pour l'ouvrir.</p>;
  if (html === null) return <p className="mb-2 text-xs text-slate-400">Conversion du document…</p>;
  return (
    <iframe
      sandbox=""
      title={nom}
      srcDoc={`<!doctype html><html><head><meta charset="utf-8"><style>${DOCX_STYLES}</style></head><body>${html}</body></html>`}
      className="mb-2 h-[70vh] w-full rounded-lg border border-slate-200 bg-white"
    />
  );
}

function formatSize(bytes) {
  const n = Number(bytes);
  if (n < 1024) return `${n} o`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} Ko`;
  return `${(n / (1024 * 1024)).toFixed(1)} Mo`;
}

/** Récupère le fichier en blob (même route /download que le téléchargement —
 * le Content-Disposition: attachment qu'elle renvoie n'a d'effet qu'en
 * navigation directe, pas via fetch+blob) et le rend selon son type :
 * image/vidéo en petite vignette toujours visible, PDF et Word (.docx) en
 * grand lecteur affiché à la demande (voir le bouton Aperçu ci-dessous). */
function BlobPreview({ pj, large }) {
  const [src, setSrc] = useState(null);
  const [blob, setBlob] = useState(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let objectUrl;
    let cancelled = false;
    fetch(`/api/attachments/${pj.id}/download`, { headers: { Authorization: `Bearer ${tokens.access}` } })
      .then((res) => (res.ok ? res.blob() : Promise.reject(new Error('Aperçu indisponible'))))
      .then((b) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(b);
        setBlob(b);
        setSrc(objectUrl);
      })
      .catch(() => { if (!cancelled) setError(true); });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [pj.id]);

  if (error) return <p className="mb-2 text-xs text-red-500">Aperçu indisponible.</p>;
  if (!src) return <p className="mb-2 text-xs text-slate-400">Chargement de l'aperçu…</p>;
  if (pj.type_mime?.startsWith('image/')) {
    return <img src={src} alt={pj.nom_original} className="mb-2 max-h-64 rounded-lg object-contain" />;
  }
  if (pj.type_mime?.startsWith('video/')) {
    return <video src={src} controls className="mb-2 max-h-64 w-full rounded-lg" />;
  }
  if (large && pj.type_mime === 'application/pdf') {
    return <iframe src={src} title={pj.nom_original} className="mb-2 h-[70vh] w-full rounded-lg border border-slate-200" />;
  }
  if (large && isDocx(pj)) {
    return <DocxPreview blob={blob} nom={pj.nom_original} />;
  }
  return null;
}

export default function AttachmentsPanel({ moduleCode, entityType, entityId, canUpload, canDelete, categories }) {
  const { user } = useAuth();
  const toast = useToast();
  const isStaff = !!user?.is_staff;
  const allowUpload = canUpload ?? isStaff;
  const allowDelete = canDelete ?? isStaff;
  const [rows, setRows] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [expandedId, setExpandedId] = useState(null);
  const [categorieChoisie, setCategorieChoisie] = useState(categories?.[0]?.value || '');
  const fileInputRef = useRef(null);
  const categorieLabel = (value) => categories?.find((c) => c.value === value)?.label;

  const load = () => {
    const params = new URLSearchParams({ module_code: moduleCode, entity_type: entityType, entity_id: entityId });
    get(`/attachments?${params}`).then(setRows).catch((e) => toast.error(e.message));
  };
  useEffect(() => { load(); }, [moduleCode, entityType, entityId]);

  const onFileSelected = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('fichier', file);
      fd.append('module_code', moduleCode);
      fd.append('entity_type', entityType);
      fd.append('entity_id', entityId);
      if (categories && categorieChoisie) fd.append('categorie', categorieChoisie);
      await uploadFile('/attachments', fd);
      toast.success('Enregistré');
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setUploading(false);
    }
  };

  const download = async (pj) => {
    try {
      const res = await fetch(`/api/attachments/${pj.id}/download`, {
        headers: { Authorization: `Bearer ${tokens.access}` },
      });
      if (!res.ok) throw new Error('Téléchargement impossible');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = pj.nom_original;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const remove = async (pj) => {
    if (!window.confirm(`Supprimer « ${pj.nom_original} » ?`)) return;
    try {
      await del(`/attachments/${pj.id}`);
      toast.success('Supprimé');
      load();
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <section className="card p-5">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">Pièces jointes</h2>
        {allowUpload && (
          <div className="flex items-center gap-2">
            {categories && (
              <select className="input !w-auto !py-1.5 text-xs" value={categorieChoisie} onChange={(e) => setCategorieChoisie(e.target.value)}>
                {categories.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            )}
            <input ref={fileInputRef} type="file" className="hidden" onChange={onFileSelected} />
            <button className="btn-ghost !py-1.5 text-xs" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
              <Paperclip size={14} /> {uploading ? 'Envoi…' : 'Joindre un fichier'}
            </button>
          </div>
        )}
      </div>

      <ul className="divide-y divide-slate-100">
        {rows.map((pj) => (
          <li key={pj.id} className="py-2 text-sm">
            {PREVIEWABLE_INLINE(pj.type_mime) && <BlobPreview pj={pj} />}
            {READABLE_ON_DEMAND(pj) && expandedId === pj.id && <BlobPreview pj={pj} large />}
            <div className="flex items-center justify-between">
              <div>
                <p className="flex items-center gap-2 text-slate-700">
                  {pj.nom_original}
                  {categorieLabel(pj.categorie) && (
                    <span className="rounded-full bg-hq-blue-light px-2 py-0.5 text-xs font-medium text-hq-blue">{categorieLabel(pj.categorie)}</span>
                  )}
                </p>
                <p className="text-xs text-slate-400">
                  {formatSize(pj.taille_octets)} · {pj.uploaded_by_nom || '—'} · {new Date(pj.created_at).toLocaleDateString('fr-FR')}
                </p>
              </div>
              <div className="flex items-center gap-1">
                {READABLE_ON_DEMAND(pj) && (
                  <button
                    className="rounded p-1.5 text-slate-400 hover:bg-hq-blue-light hover:text-hq-blue"
                    onClick={() => setExpandedId(expandedId === pj.id ? null : pj.id)}
                    title={expandedId === pj.id ? 'Fermer l\'aperçu' : 'Lire dans l\'ERP'}
                  >
                    {expandedId === pj.id ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                )}
                <button className="rounded p-1.5 text-slate-400 hover:bg-hq-blue-light hover:text-hq-blue" onClick={() => download(pj)} title="Télécharger">
                  <Download size={16} />
                </button>
                {allowDelete && (
                  <button className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600" onClick={() => remove(pj)} title="Supprimer">
                    <Trash2 size={16} />
                  </button>
                )}
              </div>
            </div>
          </li>
        ))}
      </ul>
      {rows.length === 0 && <p className="py-4 text-center text-sm text-slate-400">Aucune pièce jointe.</p>}
    </section>
  );
}
