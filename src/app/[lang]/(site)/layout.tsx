import { SiteShell } from "@/components/SiteShell";

export default function SiteLayout({ children }: LayoutProps<"/[lang]">) {
  return <SiteShell>{children}</SiteShell>;
}
