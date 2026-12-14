import { ImageIcon } from "lucide-react";
import { useRef } from "react";

type FileInputProps = {
	onFileSelect: (file: {
		dataUrl: string | ArrayBuffer;
		files: FileList;
	}) => void;
	accept?: string;
};

const FileInput = ({ onFileSelect, accept = "image/*" }: FileInputProps) => {
	const fileInputRef = useRef<HTMLInputElement>(null);

	const handleImageClick = () => {
		fileInputRef.current?.click();
	};

	const handleImageSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
		const files = event.target.files;
		if (files && files.length > 0) {
			const reader = new FileReader();

			reader.onload = (e) => {
				const result = e.target?.result;

				if (result) {
					onFileSelect({
						dataUrl: result,
						files: files,
					});
				}
			};

			reader.readAsDataURL(files[0]);
		}
	};

	return (
		<div>
			<ImageIcon
				className="size-5 cursor-pointer hover:text-primary transition-colors"
				onClick={handleImageClick}
			/>
			<input
				ref={fileInputRef}
				type="file"
				accept={accept}
				className="hidden"
				onChange={handleImageSelect}
			/>
		</div>
	);
};

export default FileInput;
