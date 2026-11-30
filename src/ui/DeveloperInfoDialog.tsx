import React from 'react';
import { IconDeveloper } from '../components/Icons';
import { Modal } from '../components/Modal';
import type { Translator } from '../i18n/locale';

declare const __APP_VERSION__: string | undefined;

const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0';
const DEVELOPER_EMAIL = 'elchinbrave83010@gmail.com';
const DEVELOPER_GITHUB_URL = 'https://github.com/elchin83010';

interface DeveloperInfoDialogProps {
  t: Translator;
  onDismiss: () => void;
}

export const DeveloperInfoDialog: React.FC<DeveloperInfoDialogProps> = ({ t, onDismiss }) => {
  return (
    <Modal
      title={t('cd_developer_info')}
      onDismiss={onDismiss}
      actions={
        <button type="button" className="btn btn-text" onClick={onDismiss}>
          {t('btn_ok')}
        </button>
      }
    >
      <div className="stack" style={{ alignItems: 'center', textAlign: 'center', paddingTop: 4 }}>
        <div className="dev-modal-avatar" aria-hidden="true">
          <IconDeveloper size={28} />
        </div>
        <div>
          <div style={{ fontWeight: 700, fontSize: '1.1rem' }}>{t('app_name')}</div>
          <div className="muted text-xs" style={{ marginTop: 2 }}>
            {t('about_version', APP_VERSION)}
          </div>
        </div>
        <div style={{ fontWeight: 600, fontSize: '0.96rem' }}>{t('about_made_by')}</div>
      </div>

      <div className="surface-tonal stack-sm" style={{ padding: 12, marginTop: 4 }}>
        <div className="dev-link-row">
          <span className="muted text-xs">{t('about_contact_email_label')}</span>
          <a href={`mailto:${DEVELOPER_EMAIL}`} className="dev-link">
            {DEVELOPER_EMAIL}
          </a>
        </div>
        <hr className="divider" />
        <div className="dev-link-row">
          <span className="muted text-xs">{t('about_github_label')}</span>
          <a
            href={DEVELOPER_GITHUB_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="dev-link"
          >
            {DEVELOPER_GITHUB_URL}
          </a>
        </div>
      </div>
    </Modal>
  );
};
