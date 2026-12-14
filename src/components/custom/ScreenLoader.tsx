import { Loader2 } from "lucide-react";

const ScreenLoader = () => {
	return (
		<div className="flex items-center justify-center h-screen">
			<Loader2 className="size-12 animate-spin text-primary" />
		</div>
	);
};

export default ScreenLoader;
