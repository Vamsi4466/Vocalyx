import Navbar from "@/components/Navbar";
import { Toaster } from "sonner";

const Layout = ({ children }: { children: React.ReactNode }) => {

  return (
    <div>
      {children}
    </div>
  );
};

export default Layout;