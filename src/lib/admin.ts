export const ADMIN_EMAILS = ['prasannmac@gmail.com', 'prasannsatyasoni@gmail.com'];

export const isAdminUser = (email: string | null | undefined): boolean => {
  if (!email) return false;
  return ADMIN_EMAILS.includes(email);
};
