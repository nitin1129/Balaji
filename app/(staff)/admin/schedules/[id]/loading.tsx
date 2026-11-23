import { FormPageSkeleton } from '@/components/staff/FormLayout';

/** While a view page loads: its header, form and preview in outline. */
export default function Loading() {
  return <FormPageSkeleton profile />;
}
