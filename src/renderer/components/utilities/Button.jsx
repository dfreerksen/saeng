// Every Bootstrap-styled button goes through here, so the class names that set
// its look live in one place. Bootstrap 6 renames them (btn-primary becomes
// btn-solid theme-primary, btn-outline-danger becomes btn-outline
// theme-danger), and then only this file has to change.
//
// `className` is for the app's own hooks (btn-edit, btn-copy, ...). Everything
// else is passed on to the <button>, including `ref`, which Tooltip needs to
// attach to the button itself. The type defaults to "button" so one inside a
// form never submits it by accident; pass type="submit" where that's wanted.
export default function Button({ variant, outline = false, size, active = false, className, type = 'button', ...props }) {
  const classes = [
    'btn',
    variant && `btn-${outline ? 'outline-' : ''}${variant}`,
    size && `btn-${size}`,
    active && 'active',
    className,
  ].filter(Boolean).join(' ');
  return <button {...props} type={type} className={classes} />;
}
