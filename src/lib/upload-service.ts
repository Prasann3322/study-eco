export const uploadToImgBB = async (file: File): Promise<string> => {
  const apiKey = (import.meta as any).env.VITE_IMGBB_API_KEY;
  
  if (!apiKey) {
    throw new Error('IMGBB_API_KEY is not configured in environment variables');
  }

  const formData = new FormData();
  formData.append('image', file);

  try {
    const response = await fetch(`https://api.imgbb.com/1/upload?key=${apiKey}`, {
      method: 'POST',
      body: formData,
    });

    if (!response.ok) {
      throw new Error('Failed to upload image to ImgBB');
    }

    const data = await response.json();
    if (data.success) {
      return data.data.url;
    } else {
      throw new Error(data.error?.message || 'Unknown error during upload');
    }
  } catch (error) {
    console.error('ImgBB Upload Error:', error);
    throw error;
  }
};
