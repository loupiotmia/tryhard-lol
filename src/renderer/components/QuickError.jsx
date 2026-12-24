import ErrorForm from './ErrorForm.jsx';

/** Ajout d'erreur au clavier (ctrl+e ou palette) : partie la plus récente présélectionnée. */
export default function QuickError({ onClose }) {
  return <ErrorForm pickGame onClose={onClose} />;
}
