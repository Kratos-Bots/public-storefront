import { useSettings } from '@/app/settings.ts';
import { accessOf } from '@/app/access.ts';
import { Brand } from '@/components/Brand.tsx';
import { AccessButtons } from '@/features/access/AccessButtons.tsx';
import { useText } from '@/text/runtime.tsx';
import classes from '@/features/access/BannedPage.module.css';

/**
 * Replaces the whole shop for a customer the owner has banned. It offers no way out of the page:
 * no sign-out (the ban is on the account, and a sign-out would only hide it), no orders, no link
 * into the shop. The reason is the owner's text, rendered as plain text only.
 */
export function BannedPage({ reason }: { reason: string | null }) {
  const settings = useSettings();
  const { t } = useText();
  const access = accessOf(settings);

  return (
    <main className={classes.root}>
      <div className={classes.panel}>
        <Brand size="lg" />
        <h1 className={classes.title}>{t('auth.ban.title')}</h1>
        {reason ? (
          <figure className={classes.reason}>
            <figcaption className={classes.reasonIntro}>{t('auth.ban.reasonIntro')}</figcaption>
            <blockquote className={classes.reasonText}>{reason}</blockquote>
          </figure>
        ) : (
          <p className={classes.fallback}>{t('auth.ban.fallback')}</p>
        )}
        <p className={classes.help}>{t('auth.ban.help')}</p>
        <AccessButtons buttons={access.deniedButtons} ariaLabel={t('auth.access.contactAriaLabel')} />
      </div>
    </main>
  );
}
